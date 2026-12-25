import { describe, expect, it, vi } from "vitest";
import { askChat, MAX_TOOL_ROUNDS } from "./chat-session";
import type { ChatBlock, ChatMessage, ChatProgress, ClaudeTurn } from "./chat-session";
import { plainCell, runChatTool, tableRows } from "./chat-tools";
import { QueryError } from "./dax-builder";

const text = (value: string): ChatBlock => ({ type: "text", text: value });
const toolUse = (id: string, input: unknown, name = "query"): ChatBlock => ({ type: "tool_use", id, name, input });

function claude(turns: ClaudeTurn[]) {
    const seen: ChatMessage[][] = [];
    const callClaude = vi.fn(async (messages: ChatMessage[]) => {
        seen.push(structuredClone(messages));
        const turn = turns.shift();
        if (!turn) {
            throw new Error("no turn left");
        }
        return turn;
    });
    return { callClaude, seen };
}

describe("askChat", () => {
    it("returns the reply of a question without tools", async () => {
        const { callClaude, seen } = claude([{ stopReason: "end_turn", content: [text("Hello.")] }]);
        const result = await askChat([], "Hi", { callClaude, runTool: vi.fn() });
        expect(result.outcome).toBe("answered");
        expect(result.reply).toBe("Hello.");
        expect(seen[0]).toEqual([{ role: "user", content: "Hi" }]);
        expect(result.messages).toHaveLength(2);
    });

    it("runs every tool call of a turn and sends all results back in one message", async () => {
        const thinking: ChatBlock = { type: "thinking", thinking: "", signature: "sig" };
        const { callClaude, seen } = claude([
            { stopReason: "tool_use", content: [thinking, toolUse("a", { measures: ["Sales Value"] }), toolUse("b", { measures: ["Stock Value Central Store"] })] },
            { stopReason: "end_turn", content: [text("Done.")] },
        ]);
        const runTool = vi.fn(async (_name: string, input: unknown) => ({ rows: [], dax: `DAX ${JSON.stringify(input)}` }));
        const progress: ChatProgress[] = [];
        const result = await askChat([], "Sales and stock?", { callClaude, runTool, onProgress: (value) => progress.push(value) });

        expect(runTool).toHaveBeenCalledTimes(2);
        expect(result.queries).toHaveLength(2);
        expect(progress).toContainEqual({ kind: "lookup", names: ["Sales Value", "Stock Value Central Store"] });
        const second = seen[1];
        expect(second).toHaveLength(3);
        // The assistant message goes back unchanged, the thinking block included.
        expect(second[1]).toEqual({ role: "assistant", content: [thinking, toolUse("a", { measures: ["Sales Value"] }), toolUse("b", { measures: ["Stock Value Central Store"] })] });
        const results = second[2].content as ChatBlock[];
        expect(results.map((block) => [block.type, block.tool_use_id])).toEqual([["tool_result", "a"], ["tool_result", "b"]]);
        expect(result.reply).toBe("Done.");
    });

    it("sends a failed tool call back as an error", async () => {
        const { callClaude, seen } = claude([
            { stopReason: "tool_use", content: [toolUse("a", { measures: ["Nope"] })] },
            { stopReason: "end_turn", content: [text("No such measure.")] },
        ]);
        const runTool = vi.fn(async () => {
            throw new QueryError("Unknown measure");
        });
        await askChat([], "?", { callClaude, runTool });
        expect((seen[1][2].content as ChatBlock[])[0]).toEqual({ type: "tool_result", tool_use_id: "a", content: "Unknown measure", is_error: true });
    });

    it("stops after the highest number of tool rounds", async () => {
        const turns = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, (_, index): ClaudeTurn => ({ stopReason: "tool_use", content: [toolUse(`t${index}`, {})] }));
        const { callClaude } = claude(turns);
        const result = await askChat([], "?", { callClaude, runTool: vi.fn(async () => ({})) });
        expect(result.outcome).toBe("too_many_steps");
        expect(callClaude).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
        expect(result.messages[result.messages.length - 1].role).toBe("user");
    });

    it("reports a refusal and a cut reply", async () => {
        const refused = await askChat([], "?", { ...claude([{ stopReason: "refusal", content: [] }]), runTool: vi.fn() });
        expect(refused.outcome).toBe("refused");
        const cut = await askChat([], "?", { ...claude([{ stopReason: "max_tokens", content: [text("Part")] }]), runTool: vi.fn() });
        expect(cut).toMatchObject({ outcome: "cut", reply: "Part" });
    });

    it("leaves no tool call open after a cut reply, so the next question still works", async () => {
        const history: ChatMessage[] = [{ role: "user", content: "One" }, { role: "assistant", content: [text("1")] }];
        const cutWith = (content: ChatBlock[]) => askChat(history, "Two", { ...claude([{ stopReason: "max_tokens", content }]), runTool: vi.fn() });
        const partly = await cutWith([text("Part"), toolUse("a", {})]);
        expect(partly.messages[partly.messages.length - 1].content).toEqual([text("Part")]);
        const callOnly = await cutWith([toolUse("a", {})]);
        expect(callOnly.outcome).toBe("cut");
        expect(callOnly.messages).toEqual(history);
    });

    it("leaves the earlier messages untouched", async () => {
        const history: ChatMessage[] = [{ role: "user", content: "One" }, { role: "assistant", content: [text("1")] }];
        const frozen = structuredClone(history);
        const result = await askChat(history, "Two", { ...claude([{ stopReason: "end_turn", content: [text("2")] }]), runTool: vi.fn() });
        expect(history).toEqual(frozen);
        expect(result.messages.slice(0, 2)).toEqual(frozen);
    });
});

describe("runChatTool", () => {
    it("lists the values of a column", async () => {
        const result = await runChatTool("list_values", { column: "date[year]" }, async () => [{ "date[year]": 2026 }, { "date[year]": 2025 }], "en-US");
        expect(result.values).toEqual([2025, 2026]);
        expect(result.more_values).toBe(false);
    });

    it("writes every measure value with the format of the measure in the model", async () => {
        const result = await runChatTool(
            "query",
            { measures: ["Sales Value", "Index Sales Value Actual/Prior YTD", "Sales Value Actual Year Customer Share"], group_by: ["customer[name]"] },
            async () => [{ "customer[name]": "A", "[__m1]": 123456.78, "[__m2]": 0.125, "[__m3]": null }],
            "en-US",
        );
        expect(result.rows).toEqual([{ "customer[name]": "A", "Sales Value": "123,457", "Index Sales Value Actual/Prior YTD": "+12.5%", "Sales Value Actual Year Customer Share": null }]);
        expect(result).not.toHaveProperty("formats");
    });

    it.each([
        ["an unknown tool", "run_dax", { query: "EVALUATE sell_in" }],
        ["an input that is no object", "query", "EVALUATE sell_in"],
        ["measures that are no list", "query", { measures: "Sales Value" }],
        ["a filter that is no object", "query", { measures: ["Sales Value"], filters: ["x"] }],
        ["a top_n that is no number", "query", { measures: ["Sales Value"], top_n: "5" }],
        ["list_values without a column", "list_values", {}],
    ])("refuses %s before a query runs", async (_, name, input) => {
        const run = vi.fn(async () => []);
        await expect(runChatTool(name, input, run, "en-US")).rejects.toThrow(QueryError);
        expect(run).not.toHaveBeenCalled();
    });
});

describe("tableRows", () => {
    it("keys the cells by the column names and writes dates as text", () => {
        const rows = tableRows({ columns: [{ name: "date[date]" }, { name: "[__m1]" }], rows: [[new Date(Date.UTC(2026, 9, 1)), 5n]] });
        expect(rows).toEqual([{ "date[date]": "2026-10-01", "[__m1]": 5 }]);
        expect(plainCell("x")).toBe("x");
    });
});
