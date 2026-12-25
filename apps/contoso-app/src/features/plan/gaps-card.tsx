import { forwardRef, useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { Switch } from "@/features/contoso/retailers";
import { Percent } from "@/features/contoso/profit-page";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatEuro } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, planGaps } from "@/queries";
import type { Row } from "@/queries/plan/gaps";
import type { DataSet, RowKind, RowScope } from "@/queries/plan/overview";
import type { Filters } from "@/queries/contoso/filters";
import { CARD, NOTE, TITLE, useWords, waiting } from "./shared";

export type Chip = "all" | "below" | "above";
type SortKey = "actual" | "plan_to_date" | "variance" | "index" | "remaining" | "growth";

/** The columns of numbers share one width: the name and the difference on a phone; the bars and all five from a tablet up. */
const GRID = "grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-x-4 md:grid-cols-[minmax(7rem,11rem)_minmax(6rem,1fr)_repeat(5,7rem)]";

/** The difference from the plan to date: green ahead, red behind. */
function Gap({ value }: { value: number | null }) {
    const { culture } = useWords();
    if (value === null) return <span className="text-muted-foreground">–</span>;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-good" : "text-bad";
    return <span className={`font-numeric font-semibold whitespace-nowrap ${tone}`}>{value > 0 ? "+" : ""}{formatEuro(value, culture)}</span>;
}

/**
 * Where the plan falls short: a switch between the distributors, the product families and the products, one row for each with a
 * plan or a sale this year, the largest shortfall against the plan to date first: the name, the plan to date and the
 * sales as two bars on one scale for every row, the sales, the plan to date, the difference with the change under it,
 * what remains of the plan of the year, and the change against the same days last year. The chips All, Below plan and Above plan, each with its count;
 * a search by name; every head sorts. A tap on a row chooses it for Sales and plan by month above, a second tap
 * lets it go. The page holds the switch and
 * the chips, so What it takes can show the products below their plan here.
 */
export const GapsCard = forwardRef<HTMLElement, { set: DataSet; filters: Filters; kind: RowKind; setKind: (kind: RowKind) => void; chip: Chip; setChip: (chip: Chip) => void; chosen: RowScope | null; onChoose: (row: RowScope | null) => void }>(function GapsCard({ set, filters, kind, setKind, chip, setChip, chosen, onChoose }, ref) {
    const { culture, t } = useWords();
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "variance", descending: false });
    const open = chosen !== null && chosen.kind === kind ? chosen : null;
    const result = useSemanticModelQuery({ connection, query: planGaps.rowsQuery(kind, set, filters) });
    const rows = useMemo(() => rowsOf<Row>(result.data), [result.data]);
    const nameOf = (name: string | null) => name ?? (kind === "distributor" ? t.otherCustomers : "–");
    const isBelow = (r: Row) => r.variance !== null && r.variance < 0;
    const isAbove = (r: Row) => r.variance !== null && r.variance >= 0 && r.plan_to_date !== null;
    const counts = { all: rows.length, below: rows.filter(isBelow).length, above: rows.filter(isAbove).length };
    const shown = useMemo(() => {
        const term = search.trim().toLowerCase();
        const keep = chip === "below" ? isBelow : chip === "above" ? isAbove : () => true;
        return rows
            .filter((r) => keep(r) && (term === "" || nameOf(r.name).toLowerCase().includes(term)))
            .sort((a, b) => {
                const [x, y] = [a[sort.key], b[sort.key]];
                if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
                return sort.descending ? y - x : x - y;
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, search, sort, chip, kind]);
    const euro = (v: number | null) => formatEuro(v, culture);
    const head = (key: SortKey, label: string, hint: string, wide?: boolean) => {
        const active = sort.key === key;
        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
        return (
            <button
                type="button"
                onClick={() => setSort({ key, descending: active ? !sort.descending : key !== "variance" && key !== "index" })}
                title={hint}
                className={`pointer-coarse:min-h-11 ${wide ? "hidden md:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded text-right outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
            >
                {active && <Arrow className="size-3 shrink-0" aria-hidden="true" />}
                {label}
            </button>
        );
    };
    const scale = Math.max(1, ...rows.flatMap((r) => [r.actual ?? 0, r.plan_to_date ?? 0]));
    const width = (v: number | null) => ({ width: `${(Math.max(0, v ?? 0) / scale) * 100}%`, minWidth: (v ?? 0) > 0 ? 2 : undefined });

    return (
        <section ref={ref} className={`${CARD} scroll-mt-20 lg:scroll-mt-40`} aria-label={t.gapsTitle}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{t.gapsTitle}</h2>
                    <p className={NOTE}>{t.gapsNote}</p>
                </div>
                <Switch<RowKind>
                    label={t.gapsTitle}
                    value={kind}
                    onChange={(next) => {
                        setKind(next);
                        setSearch("");
                        setChip("all");
                    }}
                    options={(["distributor", "family", "item"] as const).map((id) => ({ id, label: t.kinds[id] }))}
                />
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Switch<Chip>
                    label={t.gapsTitle}
                    value={chip}
                    onChange={setChip}
                    options={(["all", "below", "above"] as const).map((id) => ({ id, label: t.rows[id], count: String(counts[id]) }))}
                />
                <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`${t.search}: ${t.column[kind]}`}
                    aria-label={`${t.search}: ${t.column[kind]}`}
                    className="pointer-coarse:min-h-11 ml-auto w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
                />
            </div>
            {waiting(result.data, "h-72") ?? (
                <div className="grid gap-2">
                    <p className={`flex flex-wrap gap-x-4 gap-y-1 ${NOTE}`}>
                        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-3.5 rounded-full bg-plan/70" aria-hidden="true" />{t.colPlan}</span>
                        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-3.5 rounded-full bg-this-year" aria-hidden="true" />{t.colSales}</span>
                    </p>
                    <div className="overflow-hidden rounded-xl border border-border">
                        <div className={`${GRID} border-b border-strong-border bg-muted/60 px-3 py-2.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                            <span>{t.column[kind]}</span>
                            <span className="hidden md:block" aria-hidden="true" />
                            {head("actual", t.colSales, t.tipColSales, true)}
                            {head("plan_to_date", t.colPlan, t.tipPlanToDate, true)}
                            {head("variance", t.colGap, t.tipColGap)}
                            {head("remaining", t.colRemaining, t.tipColRemaining, true)}
                            {head("growth", t.colGrowth, t.tipColGrowth, true)}
                        </div>
                        <ul className="max-h-[30rem] overflow-y-auto overscroll-contain">
                            {shown.map((r, i) => {
                                const isOpen = open !== null && open.name === r.name;
                                return (
                                    <li key={`${r.name}-${i}`} className="border-b border-border last:border-b-0">
                                        <button
                                            type="button"
                                            aria-pressed={isOpen}
                                            onClick={() => onChoose(isOpen ? null : { kind, name: r.name })}
                                            title={isOpen ? t.collapse : t.expand}
                                            className={`pointer-coarse:min-h-11 ${GRID} w-full px-3 py-2.5 text-right text-200 leading-200 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isOpen ? "bg-signal/10 shadow-[inset_3px_0_0_var(--color-signal)]" : "hover:bg-hover"}`}
                                        >
                                            <span className={`truncate text-left ${isOpen ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"}`}>{nameOf(r.name)}</span>
                                            <span className="hidden gap-1 md:grid" aria-hidden="true">
                                                <span className="block h-1.5 rounded-full bg-plan/70" style={width(r.plan_to_date)} />
                                                <span className="block h-1.5 rounded-full bg-this-year" style={width(r.actual)} />
                                            </span>
                                            <span className="hidden font-numeric whitespace-nowrap text-foreground md:block">{euro(r.actual)}</span>
                                            <span className="hidden font-numeric whitespace-nowrap text-muted-foreground md:block">{euro(r.plan_to_date)}</span>
                                            <span className="grid">
                                                <Gap value={r.variance} />
                                                <span className="text-[10px] leading-3"><Percent value={r.index} base={r.plan_to_date} /></span>
                                            </span>
                                            <span className="hidden font-numeric whitespace-nowrap text-foreground md:block">{euro(r.remaining)}</span>
                                            <span className="hidden md:block"><Percent value={r.growth} base={r.prior} /></span>
                                        </button>
                                    </li>
                                    );
                            })}
                            {shown.length === 0 && <li className="px-3 py-3 text-200 leading-200 text-muted-foreground">–</li>}
                        </ul>
                    </div>
                </div>
            )}
        </section>
    );
});
