import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";

import type { Sort } from "./shared";

/** The head of a column that orders the rows: a first tap the highest first (a name from A), a second tap the other way round. */
export function SortHead<K extends string>({ id, label, sort, onSort, end, className, tip, children }: { id: K; label: string; sort: Sort<K>; onSort: (sort: Sort<K>) => void; end?: boolean; className?: string; tip?: string; children?: ReactNode }) {
    const { culture } = useViewer();
    const w = words(culture);
    const active = sort.key === id;
    const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
    return (
        <button
            type="button"
            onClick={() => onSort({ key: id, descending: active ? !sort.descending : id !== "name" })}
            title={tip ? `${tip}\n${w.sortBy} ${label}` : `${w.sortBy} ${label}`}
            aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
            className={`pointer-coarse:min-h-11 ${className ?? "inline-flex"} min-w-0 pointer-coarse:min-w-11 items-center gap-1.5 rounded whitespace-nowrap outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${end ? "justify-end text-right" : ""} ${active ? "text-foreground" : ""}`}
        >
            {children}
            <span className="truncate">{label}</span>
            <Arrow className={`-ml-0.5 size-3 shrink-0 ${active ? "" : "invisible"}`} aria-hidden="true" />
        </button>
    );
}
