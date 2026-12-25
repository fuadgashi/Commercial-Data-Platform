import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ViewerContext } from "@/hooks/viewer.context";
import { MAX_TOOL_ROUNDS } from "@/lib/chat/chat-session";
import { ChatPanel } from "./chat-panel";

const invoke = vi.fn();
const querySemanticModel = vi.fn();

vi.mock("@/lib/rayfin-client", () => ({
    getRayfinClient: () => ({ functions: { chatTurn: { invoke } } }),
}));

vi.mock("@/hooks/use-semantic-model-query", () => ({
    querySemanticModel: (...args: unknown[]) => querySemanticModel(...args),
}));

type Props = Parameters<typeof ChatPanel>[0];

/** The panel in English, as the viewer's culture picks the words. */
function panel(props: Props) {
    return (
        <ViewerContext.Provider value={{ privilege: null, culture: "en-US" }}>
            <ChatPanel {...props} />
        </ViewerContext.Provider>
    );
}

function ask(question: string) {
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("ChatPanel", () => {
    beforeEach(() => {
        invoke.mockReset();
        querySemanticModel.mockReset();
    });

    it("stays out of the page while closed", () => {
        render(panel({ open: false, onClose: () => undefined }));
        expect(screen.getByLabelText("Assistant", { selector: "aside" }).className).toBe("hidden");
    });

    it("widens to the whole width and back from the button in the header", () => {
        const onWideChange = vi.fn();
        const { rerender } = render(panel({ open: true, onClose: () => undefined, wide: false, onWideChange }));
        const aside = screen.getByLabelText("Assistant", { selector: "aside" });
        expect(aside.className).toContain("md:w-[25rem]");

        fireEvent.click(screen.getByRole("button", { name: "Full width" }));
        expect(onWideChange).toHaveBeenLastCalledWith(true);

        rerender(panel({ open: true, onClose: () => undefined, wide: true, onWideChange }));
        expect(aside.className).toContain("md:flex-1");
        const button = screen.getByRole("button", { name: "Side panel" });
        expect(button.getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(button);
        expect(onWideChange).toHaveBeenLastCalledWith(false);
    });

    it("has no widen button below 768 pixels, where the app passes no onWideChange", () => {
        render(panel({ open: true, onClose: () => undefined }));
        expect(screen.queryByRole("button", { name: "Full width" })).toBeNull();
        expect(screen.getByLabelText("Assistant", { selector: "aside" }).className).toContain("fixed inset-0");
    });

    it("returns to the side of the page on Esc", () => {
        const onWideChange = vi.fn();
        render(panel({ open: true, onClose: () => undefined, wide: true, onWideChange }));
        fireEvent.keyDown(window, { key: "Escape" });
        expect(onWideChange).toHaveBeenCalledWith(false);
    });

    it("shows what the chat looks up, runs the query that Claude asks for as DAX and shows the reply as formatted text", async () => {
        let release: (value: unknown) => void = () => undefined;
        invoke
            .mockResolvedValueOnce({
                stopReason: "tool_use",
                content: JSON.stringify([{ type: "tool_use", id: "t1", name: "query", input: { measures: ["Sales Value", "Balance"] } }]),
            })
            .mockResolvedValueOnce({ stopReason: "end_turn", content: JSON.stringify([{ type: "text", text: "Sales are **12**." }]) });
        querySemanticModel.mockReturnValue(new Promise((resolve) => { release = resolve; }));

        render(panel({ open: true, onClose: () => undefined }));
        ask("What are sales?");

        await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Looking up Sales Value, Balance…"));
        release({ status: "success", table: { columns: [{ name: "[__m1]" }, { name: "[__m2]" }], rows: [[12, 3]] } });

        await waitFor(() => expect(screen.getByText("12").tagName).toBe("STRONG"));
        // The DAX goes to Claude with each result, and never shows in the panel.
        expect(screen.queryByText(/SUMMARIZECOLUMNS/)).toBeNull();
        expect(querySemanticModel).toHaveBeenCalledTimes(1);
        expect(String(querySemanticModel.mock.calls[0][1])).toContain('"__m1", [Sales Value]');

        const first = invoke.mock.calls[0][0] as { messages: string };
        expect(JSON.parse(first.messages)).toEqual([{ role: "user", content: "What are sales?" }]);
        const second = JSON.parse((invoke.mock.calls[1][0] as { messages: string }).messages) as { role: string; content: { type: string; content?: string }[] }[];
        expect(second).toHaveLength(3);
        const result = JSON.parse(second[2].content[0].content ?? "");
        expect(result).toMatchObject({ rows: [{ "Sales Value": "12", Balance: "3" }], more_rows: false });
        expect(result.dax).toContain("SUMMARIZECOLUMNS");
    });

    it("shows a cut-off answer as far as it got, with a note and no error", async () => {
        invoke.mockResolvedValueOnce({ stopReason: "max_tokens", content: JSON.stringify([{ type: "text", text: "Part of the answer" }]) });
        render(panel({ open: true, onClose: () => undefined }));
        ask("Everything?");
        await waitFor(() => expect(screen.getByText("Part of the answer")).toBeTruthy());
        expect(screen.getByText("The answer was cut off. Ask a narrower question.")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it.each([
        ["refused", "The assistant declined this question. Try asking it another way.", () => {
            invoke.mockResolvedValueOnce({ stopReason: "refusal", content: JSON.stringify([]) });
        }],
        ["too_many_steps", "This question needed too many lookups. Ask a narrower question.", () => {
            for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
                invoke.mockResolvedValueOnce({
                    stopReason: "tool_use",
                    content: JSON.stringify([{ type: "tool_use", id: `t${round}`, name: "query", input: { measures: ["Sales Value"] } }]),
                });
            }
            querySemanticModel.mockResolvedValue({ status: "success", table: { columns: [{ name: "[__m1]" }], rows: [[1]] } });
        }],
    ])("leaves the conversation as before a question that ends in %s", async (_outcome, note, prepare) => {
        invoke.mockResolvedValueOnce({ stopReason: "end_turn", content: JSON.stringify([{ type: "text", text: "First answer." }]) });
        prepare();
        invoke.mockResolvedValueOnce({ stopReason: "end_turn", content: JSON.stringify([{ type: "text", text: "Third answer." }]) });

        render(panel({ open: true, onClose: () => undefined }));
        ask("First?");
        await waitFor(() => expect(screen.getByText("First answer.")).toBeTruthy());
        ask("Second?");
        await waitFor(() => expect(screen.getByText(note)).toBeTruthy());
        expect(screen.queryByRole("alert")).toBeNull();
        ask("Third?");
        await waitFor(() => expect(screen.getByText("Third answer.")).toBeTruthy());

        const last = JSON.parse((invoke.mock.calls[invoke.mock.calls.length - 1][0] as { messages: string }).messages);
        expect(last).toEqual([
            { role: "user", content: "First?" },
            { role: "assistant", content: [{ type: "text", text: "First answer." }] },
            { role: "user", content: "Third?" },
        ]);
    });

    it("shows a failure and asks the same question again on Try again", async () => {
        invoke
            .mockRejectedValueOnce(new Error("The assistant did not answer in time."))
            .mockResolvedValueOnce({ stopReason: "end_turn", content: JSON.stringify([{ type: "text", text: "Here." }]) });

        render(panel({ open: true, onClose: () => undefined }));
        ask("Stock?");
        await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("The assistant did not answer in time."));
        fireEvent.click(screen.getByRole("button", { name: /Try again/ }));

        await waitFor(() => expect(screen.getByText("Here.")).toBeTruthy());
        expect(screen.queryByRole("alert")).toBeNull();
        expect(JSON.parse((invoke.mock.calls[1][0] as { messages: string }).messages)).toEqual([{ role: "user", content: "Stock?" }]);
    });
});
