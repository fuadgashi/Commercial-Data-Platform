import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { formatEuro, formatShortEuro } from "@/lib/format";
import { toneOf, useWords } from "./shared";

/**
 * A signed euro amount in the tone of its change: what a row added to the market or took from it. `short` writes it as
 * "+3,14 M €", with the full amount on hover.
 */
export function Signed({ value, rise = "good", short = false }: { value: number | null; rise?: "good" | "bad"; short?: boolean }) {
    const { culture } = useWords();
    if (value === null) return <span className="text-muted-foreground">–</span>;
    const sign = value > 0 ? "+" : "";
    return (
        <span className={`font-numeric font-semibold whitespace-nowrap ${toneOf(value, rise)}`} title={short ? `${sign}${formatEuro(value, culture)}` : undefined}>
            {sign}{short ? formatShortEuro(value, culture) : formatEuro(value, culture)}
        </span>
    );
}

export interface Column<T> {
    key: keyof T & string;
    label: string;
    tip?: string;
    render: (row: T) => ReactNode;
    /** Shown from a tablet up only. */
    wide?: boolean;
    /** Not sortable, such as a column of words. */
    text?: boolean;
    /** The width of the column; 7rem when not given. */
    width?: string;
    /** Set to the left, head and cells, such as a column of names; to the right when not given. */
    left?: boolean;
}

/**
 * A table of the pages of Import: the name on the left and the columns of numbers, each one width, on the right; on a
 * phone the columns marked `wide` drop out, and the name stands on its own line over the numbers; with five columns or more it does so in every card below 56rem. The heads stay at the top while the rows scroll. A search by name over it;
 * every head of numbers sorts, the largest first on the first tap. A tap on a row calls `onRow`.
 */
export function Table<T extends { name: string | null }>({ rows, nameLabel, columns, sort: first, onRow, searchLabel, top, empty, lead, sub }: {
    rows: T[];
    nameLabel: string;
    columns: Column<T>[];
    sort: { key: keyof T & string; descending: boolean };
    onRow?: (row: T) => void;
    searchLabel?: string;
    /** Beside the search, such as the chips of a status. */
    top?: ReactNode;
    /** The words of an empty table. */
    empty?: string;
    /** A mark before the name, such as the dot of a group. */
    lead?: (row: T) => ReactNode;
    /** A grey second line under the name, such as a product family. */
    sub?: (row: T) => ReactNode;
}) {
    const { t } = useWords();
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState(first);
    const shown = useMemo(() => {
        const term = search.trim().toLowerCase();
        return rows
            .filter((r) => term === "" || (r.name ?? "").toLowerCase().includes(term))
            .sort((a, b) => {
                const [x, y] = [a[sort.key] as unknown, b[sort.key] as unknown];
                if (typeof x !== "number" || typeof y !== "number") return x === y ? 0 : typeof x !== "number" ? 1 : -1;
                return sort.descending ? y - x : x - y;
            });
    }, [rows, search, sort]);
    const width = (c: Column<T>) => c.width ?? "7rem";
    const grid = {
        "--cols": `repeat(${columns.filter((c) => !c.wide).length}, minmax(0,1fr))`,
        "--cols-md": ["minmax(0,1fr)", ...columns.map(width)].join(" "),
        "--cols-under": `repeat(${columns.length}, minmax(0,1fr))`,
    } as CSSProperties;
    const many = columns.length >= 5;
    const GRID = `grid grid-cols-(--cols) items-center gap-x-3 gap-y-1 ${many ? "md:grid-cols-(--cols-under) @4xl:grid-cols-(--cols-md)" : "md:grid-cols-(--cols-md)"}`;
    const NAME = many ? "col-span-full @4xl:col-span-1" : "col-span-full md:col-span-1";
    const cell = (c: Column<T>) => (c.wide ? "hidden md:block" : "block");

    return (
        <div className="@container flex min-h-0 flex-1 flex-col gap-3">
            {(searchLabel || top) && (
                <div className="flex flex-wrap items-center gap-2">
                    {top}
                    {searchLabel && (
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={`${t.search}: ${searchLabel}`}
                            aria-label={`${t.search}: ${searchLabel}`}
                            className="pointer-coarse:min-h-11 ml-auto w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
                        />
                    )}
                </div>
            )}
            {/* `relative` keeps the words for a screen reader in the rows inside the box, or they lengthen the page */}
            <ul className="relative max-h-[32rem] min-h-0 overflow-y-auto overscroll-contain">
                <li className={`${GRID} sticky top-0 z-[1] border-b border-strong-border bg-card px-1 pb-1.5 text-100 leading-100 font-semibold text-muted-foreground`} style={grid}>
                    <span className={NAME}>{nameLabel}</span>
                    {columns.map((c) => {
                        if (c.text) return <span key={c.key} className={`${cell(c)} truncate ${c.left ? "text-left" : "text-right"}`} title={c.tip}>{c.label}</span>;
                        const active = sort.key === c.key;
                        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
                        return (
                            <button
                                key={c.key}
                                type="button"
                                onClick={() => setSort({ key: c.key, descending: active ? !sort.descending : true })}
                                title={c.tip}
                                className={`pointer-coarse:min-h-11 ${c.wide ? "hidden md:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded text-right outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
                            >
                                {active && <Arrow className="size-3 shrink-0" aria-hidden="true" />}
                                {c.label}
                            </button>
                        );
                    })}
                </li>
                {shown.map((r, i) => {
                    const cells = (
                        <>
                            {lead || sub ? (
                                <span className={`${NAME} flex min-w-0 items-center gap-2 text-left`}>
                                    {lead?.(r)}
                                    <span className="grid min-w-0">
                                        <span className="truncate font-semibold text-foreground" title={r.name ?? undefined}>{r.name ?? "–"}</span>
                                        {sub && <span className="truncate text-100 leading-100 text-muted-foreground">{sub(r)}</span>}
                                    </span>
                                </span>
                            ) : (
                                <span className={`${NAME} truncate text-left font-semibold text-foreground`} title={r.name ?? undefined}>{r.name ?? "–"}</span>
                            )}
                            {columns.map((c) => <span key={c.key} className={`${cell(c)} truncate font-numeric whitespace-nowrap text-foreground ${c.left ? "text-left" : ""}`}>{c.render(r)}</span>)}
                        </>
                    );
                    const row = `${GRID} w-full border-b border-border px-1 py-2.5 text-right text-200 leading-200`;
                    return (
                        <li key={`${r.name}-${i}`}>
                            {onRow ? (
                                <button type="button" onClick={() => onRow(r)} className={`pointer-coarse:min-h-11 ${row} outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring`} style={grid}>{cells}</button>
                            ) : (
                                <div className={row} style={grid}>{cells}</div>
                            )}
                        </li>
                    );
                })}
                {shown.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{empty ?? t.noRows}</li>}
            </ul>
        </div>
    );
}
