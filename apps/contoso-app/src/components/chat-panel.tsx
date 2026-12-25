import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PanelLeft, RotateCcw, SendHorizontal, SquarePen, X } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { querySemanticModel } from "@/hooks/use-semantic-model-query";
import { askChat } from "@/lib/chat/chat-session";
import type { ChatBlock, ChatMessage, ChatOutcome, ChatProgress } from "@/lib/chat/chat-session";
import { runChatTool, tableRows } from "@/lib/chat/chat-tools";
import { words } from "@/lib/format";
import { getRayfinClient } from "@/lib/rayfin-client";
import { cn } from "@/lib/utils";
import { connection } from "@/queries/connection";

// A function call runs at most 240 seconds.
const INVOKE_TIMEOUT_MS = 240_000;

interface ChatEntry {
    id: number;
    question: string;
    reply: string;
    outcome?: ChatOutcome;
    error?: string;
}

async function runDax(dax: string) {
    const result = await querySemanticModel(connection, dax, false);
    if (result.status !== "success") {
        throw new Error(result.error.message);
    }
    return tableRows(result.table);
}

const markdownClass = [
    "space-y-2 break-words text-200 leading-relaxed",
    "[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5",
    "[&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold",
    "[&_code]:rounded [&_code]:bg-background [&_code]:px-1 [&_code]:text-100",
    "[&_table]:block [&_table]:w-full [&_table]:overflow-x-auto [&_table]:text-100",
    "[&_th]:border-b [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold",
    "[&_td]:border-b [&_td]:border-border/60 [&_td]:px-2 [&_td]:py-1",
].join(" ");

const HEADER_BUTTON =
    "grid size-10 pointer-coarse:size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

/** True on a touch screen, where the focus of a field opens the keyboard over the panel. */
const touchScreen = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

interface ChatPanelProps {
    open: boolean;
    onClose: () => void;
    /** True while the panel fills the whole width right of the menu. */
    wide?: boolean;
    /** Leave out below 768 pixels: the panel then covers the window and has no widen button. */
    onWideChange?: (wide: boolean) => void;
}

/** The chat beside the current page: questions on the semantic model "Commercial-Model", answered by the assistant. */
export function ChatPanel({ open, onClose, wide = false, onWideChange }: ChatPanelProps) {
    const { culture } = useViewer();
    const w = words(culture).chat;
    const [entries, setEntries] = useState<ChatEntry[]>([]);
    const [draft, setDraft] = useState("");
    const [progress, setProgress] = useState<ChatProgress | null>(null);
    // The messages as the Claude API reads them; they only grow, so Claude reads back what Claude wrote.
    const messagesRef = useRef<ChatMessage[]>([]);
    const nextIdRef = useRef(1);
    const endRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const busy = progress !== null;

    useEffect(() => {
        endRef.current?.scrollIntoView?.({ block: "end" });
    }, [entries, progress]);

    useEffect(() => {
        if (open && !touchScreen()) {
            inputRef.current?.focus();
        }
    }, [open]);

    // Esc returns the wide panel to the side of the page
    useEffect(() => {
        if (!open || !wide || !onWideChange) {
            return;
        }
        const onEscape = (event: globalThis.KeyboardEvent) => {
            if (event.key === "Escape") {
                onWideChange(false);
            }
        };
        window.addEventListener("keydown", onEscape);
        return () => window.removeEventListener("keydown", onEscape);
    }, [open, wide, onWideChange]);

    const ask = useCallback(async (question: string, retryId?: number) => {
        const id = retryId ?? nextIdRef.current++;
        setEntries((current) => retryId === undefined
            ? [...current, { id, question, reply: "" }]
            : current.map((entry) => entry.id === id ? { id, question, reply: "" } : entry));
        setProgress({ kind: "thinking" });
        try {
            const result = await askChat(messagesRef.current, question, {
                callClaude: async (messages) => {
                    const turn = await getRayfinClient().functions.chatTurn.invoke(
                        { messages: JSON.stringify(messages) },
                        { timeoutMs: INVOKE_TIMEOUT_MS },
                    );
                    return { stopReason: turn.stopReason, content: JSON.parse(turn.content) as ChatBlock[] };
                },
                runTool: (name, input) => runChatTool(name, input, runDax, culture),
                onProgress: setProgress,
            });
            // A refused question and one that ran out of lookups leave the conversation as before the question, as a failure does.
            if (result.outcome !== "refused" && result.outcome !== "too_many_steps") {
                messagesRef.current = result.messages;
            }
            setEntries((current) => current.map((entry) => entry.id === id
                ? { ...entry, reply: result.reply, outcome: result.outcome }
                : entry));
        } catch (caught) {
            // A failed question leaves the conversation as before it, so "Try again" asks the question again.
            const message = caught instanceof Error ? caught.message : String(caught);
            setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, error: message } : entry));
        } finally {
            setProgress(null);
        }
    }, [culture]);

    const send = () => {
        const question = draft.trim();
        if (question === "" || busy) {
            return;
        }
        setDraft("");
        void ask(question);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
        }
    };

    const newChat = () => {
        messagesRef.current = [];
        setEntries([]);
        setDraft("");
        inputRef.current?.focus();
    };

    const outcomeNote: Partial<Record<ChatOutcome, string>> = { refused: w.refused, cut: w.cut, too_many_steps: w.tooManySteps };
    const progressText = progress === null
        ? null
        : progress.kind === "thinking"
            ? w.thinking
            : progress.names.length > 0 ? `${w.lookingUp} ${progress.names.join(", ")}…` : w.lookingUpData;
    const lastId = entries[entries.length - 1]?.id;

    return (
        <aside
            aria-label={w.title}
            className={open
                ? cn(
                    "fixed inset-0 z-[60] flex w-full flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:sticky md:inset-auto md:top-0 md:z-auto md:h-screen md:border-l md:border-border md:pt-0 md:pb-0",
                    wide ? "md:w-auto md:min-w-0 md:flex-1" : "md:w-[25rem] md:shrink-0",
                )
                : "hidden"}
        >
            <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-4 lg:h-20 lg:px-5">
                <div className="flex min-w-0 items-center gap-2">
                    {/* Business rule: from 768 pixels a button in the header widens the panel to the whole width right of the menu and back; below 768 pixels the AI assistant covers the whole window without the button (docs/app.md, AI assistant) */}
                    {onWideChange && (
                        <button
                            type="button"
                            onClick={() => onWideChange(!wide)}
                            aria-pressed={wide}
                            aria-label={wide ? w.side : w.wide}
                            title={wide ? w.side : w.wide}
                            className={cn(HEADER_BUTTON, "hidden md:grid")}
                        >
                            <PanelLeft className="icon-size-300" aria-hidden="true" />
                        </button>
                    )}
                    <h2 className="min-w-0 font-page-title text-400 leading-400 font-bold text-emphasis-foreground">{w.title}</h2>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={newChat} disabled={busy || entries.length === 0} aria-label={w.newChat} title={w.newChat} className={HEADER_BUTTON}>
                        <SquarePen className="icon-size-300" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={onClose} aria-label={w.close} title={w.close} className={HEADER_BUTTON}>
                        <X className="icon-size-300" aria-hidden="true" />
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 lg:px-5" aria-live="polite">
                <div className={cn("space-y-4", wide && "mx-auto w-full max-w-3xl")}>
                    {entries.length === 0 && (
                        <p className="text-200 leading-200 text-muted-foreground">{w.empty}</p>
                    )}
                    {entries.map((entry) => (
                        <div key={entry.id} className="space-y-2">
                            <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-brand px-3 py-2 text-200 whitespace-pre-wrap break-words text-on-brand">
                                {entry.question}
                            </p>
                            {entry.reply !== "" && (
                                <div className="mr-4 rounded-2xl bg-accent px-3 py-2 text-foreground">
                                    <div className={markdownClass}>
                                        <Markdown remarkPlugins={[remarkGfm]}>{entry.reply}</Markdown>
                                    </div>
                                </div>
                            )}
                            {entry.outcome && outcomeNote[entry.outcome] && (
                                <p className="text-100 leading-100 text-muted-foreground">{outcomeNote[entry.outcome]}</p>
                            )}
                            {entry.error && (
                                <div role="alert" className="space-y-1 text-200 leading-200 text-destructive">
                                    <p className="break-words">{w.error} {entry.error}</p>
                                    {entry.id === lastId && !busy && (
                                        <button
                                            type="button"
                                            onClick={() => void ask(entry.question, entry.id)}
                                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-foreground hover:bg-hover"
                                        >
                                            <RotateCcw className="icon-size-200" aria-hidden="true" /> {w.tryAgain}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                    {progressText !== null && <p role="status" className="text-200 leading-200 text-muted-foreground">{progressText}</p>}
                    <div ref={endRef} />
                </div>
            </div>

            <div className="border-t border-border p-4">
                <div className={cn("flex items-end gap-2", wide && "mx-auto w-full max-w-3xl")}>
                    <label htmlFor="chat-question" className="sr-only">{w.question}</label>
                    <textarea
                        id="chat-question"
                        ref={inputRef}
                        rows={2}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={onKeyDown}
                        placeholder={w.placeholder}
                        className="min-h-12 flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2 text-200 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <button
                        type="button"
                        onClick={send}
                        disabled={busy || draft.trim() === ""}
                        aria-label={w.send}
                        title={w.send}
                        className="rounded-xl bg-brand p-3 text-on-brand transition-colors disabled:bg-accent disabled:text-muted-foreground"
                    >
                        <SendHorizontal className="icon-size-300" aria-hidden="true" />
                    </button>
                </div>
                <p className={`mt-2 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-brand${wide ? " mx-auto w-full max-w-3xl" : ""}`}>{w.aiNotice}</p>
            </div>
        </aside>
    );
}
