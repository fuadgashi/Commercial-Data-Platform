import { useEffect, useRef, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";

/** The button of the filters in the top line, with the number of the active filters. */
export function FilterButton({ active, open, onClick }: { active: number; open: boolean; onClick: () => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    return (
        <button
            type="button"
            onClick={onClick}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={active > 0 ? `${w.filters}: ${active}` : w.filters}
            title={w.filters}
            className="relative grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
            <SlidersHorizontal className="icon-size-300" aria-hidden="true" />
            {active > 0 && (
                <span aria-hidden="true" className="absolute top-0 right-0 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 font-numeric text-100 leading-100 font-bold text-on-brand">
                    {active}
                </span>
            )}
        </button>
    );
}

/** The filters as a sheet from the bottom of the window; it closes on the cross, on Escape or on a tap outside it. */
export function FilterSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
    const { culture } = useViewer();
    const w = words(culture);
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [open]);
    return (
        <dialog
            ref={ref}
            aria-label={w.filters}
            onClose={onClose}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className={[
                "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-2xl",
                "translate-y-full open:translate-y-0 starting:open:translate-y-full",
                "transition-[translate,display,overlay] transition-discrete duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
                "backdrop:bg-black/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-300",
                "open:backdrop:bg-black/40 starting:open:backdrop:bg-black/0",
                "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
            ].join(" ")}
        >
            <div className="flex flex-col gap-3 px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                <header className="flex items-center justify-between gap-3">
                    <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">{w.filters}</h2>
                    <button type="button" onClick={onClose} aria-label={w.close} title={w.close} className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
                        <X className="icon-size-300" aria-hidden="true" />
                    </button>
                </header>
                {open && children}
            </div>
        </dialog>
    );
}
