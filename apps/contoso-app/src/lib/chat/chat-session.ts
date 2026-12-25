/**
 * One question of the chat, from the question to the reply.
 *
 * Each call of the chat function runs one Claude turn. While Claude asks for tools, the browser runs
 * the tool calls and sends the results back in the next call. The messages travel unchanged and only
 * grow, so Claude reads back what Claude wrote, thinking blocks included.
 */

/** One content block of the Claude API, kept as the API returns it. */
export type ChatBlock = { type: string } & Record<string, unknown>;

export interface ChatMessage {
    role: "user" | "assistant";
    content: string | ChatBlock[];
}

export interface ClaudeTurn {
    stopReason: string | null;
    content: ChatBlock[];
}

/** What the chat is doing: thinking, or looking up these measures and columns. */
export type ChatProgress = { kind: "thinking" } | { kind: "lookup"; names: string[] };

export interface ChatDeps {
    /** Runs one Claude turn on the messages. */
    callClaude: (messages: ChatMessage[]) => Promise<ClaudeTurn>;
    /** Runs one tool call; a thrown error goes back to Claude as the result of the tool. */
    runTool: (name: string, input: unknown) => Promise<Record<string, unknown>>;
    /** Tells the panel what the chat is doing. */
    onProgress?: (progress: ChatProgress) => void;
}

/** answered: a full reply; refused: Claude declined; cut: the reply reached max_tokens; too_many_steps: the lookups ran out. */
export type ChatOutcome = "answered" | "refused" | "cut" | "too_many_steps";

export interface ChatTurnResult {
    /** The messages of the conversation after this question. */
    messages: ChatMessage[];
    outcome: ChatOutcome;
    /** The text of the reply. */
    reply: string;
    /** The DAX queries that ran for this question. */
    queries: string[];
}

/** A question gets at most this many rounds of tool calls. */
export const MAX_TOOL_ROUNDS = 8;

function textOf(content: ChatBlock[]): string {
    return content
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text as string)
        .join("");
}

/**
 * The messages without the tool calls of a cut-off last reply. The Claude API refuses a tool call without
 * its result, so a call left open here would fail every later question. A reply with nothing else in it
 * goes with the question before it.
 */
function withoutOpenCalls(messages: ChatMessage[]): ChatMessage[] {
    const last = messages[messages.length - 1];
    const kept = (last.content as ChatBlock[]).filter((block) => block.type !== "tool_use");
    if (textOf(kept).trim() !== "") {
        return [...messages.slice(0, -1), { role: "assistant", content: kept }];
    }
    let question = messages.length - 1;
    while (typeof messages[question].content !== "string") {
        question -= 1;
    }
    return messages.slice(0, question);
}

/** The measures and columns that a round of tool calls looks up, at most four. */
export function lookupNames(calls: ChatBlock[]): string[] {
    const names = calls.flatMap((call) => {
        const input = call.input as Record<string, unknown> | undefined;
        if (call.name === "query" && Array.isArray(input?.measures)) {
            return input.measures.filter((measure): measure is string => typeof measure === "string");
        }
        if (call.name === "list_values" && typeof input?.column === "string") {
            return [input.column];
        }
        return [];
    });
    return [...new Set(names)].slice(0, 4);
}

/** Asks one question and runs the tool calls of Claude until Claude replies. */
export async function askChat(history: ChatMessage[], question: string, deps: ChatDeps): Promise<ChatTurnResult> {
    const messages: ChatMessage[] = [...history, { role: "user", content: question }];
    const queries: string[] = [];
    const replies: string[] = [];

    for (let round = 0; ; round += 1) {
        deps.onProgress?.({ kind: "thinking" });
        const turn = await deps.callClaude(messages);
        messages.push({ role: "assistant", content: turn.content });
        const text = textOf(turn.content);
        if (text.trim() !== "") {
            replies.push(text);
        }
        const reply = replies.join("\n\n");

        if (turn.stopReason === "refusal") {
            return { messages, outcome: "refused", reply, queries };
        }
        // A reply that reached max_tokens is shown as far as it got, marked as cut off; it is no error.
        if (turn.stopReason === "max_tokens") {
            return { messages: withoutOpenCalls(messages), outcome: "cut", reply, queries };
        }
        const calls = turn.content.filter((block) => block.type === "tool_use");
        if (turn.stopReason !== "tool_use" || calls.length === 0) {
            return { messages, outcome: "answered", reply, queries };
        }

        deps.onProgress?.({ kind: "lookup", names: lookupNames(calls) });
        // Every tool call of one turn gets a result, and all results go back in one message.
        const results = await Promise.all(calls.map(async (call): Promise<ChatBlock> => {
            try {
                const result = await deps.runTool(String(call.name), call.input);
                if (typeof result.dax === "string") {
                    queries.push(result.dax);
                }
                return { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(result) };
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return { type: "tool_result", tool_use_id: call.id, content: message, is_error: true };
            }
        }));
        messages.push({ role: "user", content: results });

        if (round + 1 >= MAX_TOOL_ROUNDS) {
            return { messages, outcome: "too_many_steps", reply, queries };
        }
    }
}
