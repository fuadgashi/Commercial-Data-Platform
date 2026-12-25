import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ViewerContext } from "@/hooks/viewer.context";
import { FilterButton, FilterSheet } from "./filter-sheet";

const english = { privilege: null, culture: "en-US" };

describe("FilterButton", () => {
    it("names the filters and shows no number while no filter is active", () => {
        const onClick = vi.fn();
        render(<ViewerContext.Provider value={english}><FilterButton active={0} open={false} onClick={onClick} /></ViewerContext.Provider>);
        const button = screen.getByRole("button", { name: "Filters" });
        expect(button.textContent).toBe("");
        fireEvent.click(button);
        expect(onClick).toHaveBeenCalledOnce();
    });

    it("shows the number of the active filters", () => {
        render(<ViewerContext.Provider value={english}><FilterButton active={2} open={false} onClick={() => undefined} /></ViewerContext.Provider>);
        expect(screen.getByRole("button", { name: "Filters: 2" }).textContent).toBe("2");
    });
});

describe("FilterSheet", () => {
    // jsdom has no showModal and no close of a dialog
    beforeEach(() => {
        HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        HTMLDialogElement.prototype.close = function () { this.open = false; };
    });

    const sheet = (open: boolean, onClose: () => void) => (
        <ViewerContext.Provider value={english}><FilterSheet open={open} onClose={onClose}><p>Group</p></FilterSheet></ViewerContext.Provider>
    );

    it("holds the filters only while open", () => {
        const { rerender } = render(sheet(false, () => undefined));
        expect(screen.queryByText("Group")).toBeNull();
        rerender(sheet(true, () => undefined));
        expect(screen.getByRole("dialog", { name: "Filters" })).toContainElement(screen.getByText("Group"));
        rerender(sheet(false, () => undefined));
        expect(screen.queryByText("Group")).toBeNull();
    });

    it("closes on the cross and on a tap outside, and stays open on a tap inside", () => {
        const onClose = vi.fn();
        render(sheet(true, onClose));
        fireEvent.click(screen.getByText("Group"));
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        fireEvent.click(screen.getByRole("dialog"));
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});
