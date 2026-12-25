import { useState, type KeyboardEvent, type ReactNode } from "react";

import { Dot } from "@/features/contoso/parts";
import { Percent } from "@/features/contoso/profit-page";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatChange, formatEuro, formatMonth, formatMonthLetter, formatShortEuro } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, planOverview } from "@/queries";
import type { DataSet, Month, RowScope } from "@/queries/plan/overview";
import type { Filters } from "@/queries/contoso/filters";
import { NOTE, useWords, waiting } from "./shared";

/**
 * Sales and plan by month: the 12 months of this year, each month two columns side by side on one scale with lines
 * at a quarter, a half and three quarters of it, the plan of the month in the plan's colour and the sales in this year's,
 * with a narrow light column of the same month last year before them, and over each month that has begun its change against the plan to date, green ahead
 * and red behind. A month to come holds the plan alone, its column outlined. A strip over the chart shows one month:
 * this month, or the month under the pointer, the tap or, once the chart has the focus, the arrow keys: the sales with the
 * change against the plan to date, the plan to date for this month or the plan of a month gone or to come, and last year.
 * The chart follows the width of its card: a narrow card leaves the changes over the months to the strip, and a card of a
 * phone writes the shortest names of the months.
 */
export function MonthsChart({ set, filters, row = null }: { set: DataSet; filters: Filters; row?: RowScope | null }) {
    const { culture, t } = useWords();
    const [at, setAt] = useState<number | null>(null);
    const result = useSemanticModelQuery({ connection, query: planOverview.monthsQuery(set, filters, row) });
    const today = new Date();
    const year = today.getFullYear();
    const now = today.getMonth();
    const byKey = new Map(rowsOf<Month>(result.data).map((m) => [m.year_month_key, m]));
    const months = Array.from({ length: 12 }, (_, i) => byKey.get(year * 100 + i + 1) ?? { year_month_key: year * 100 + i + 1, actual: null, plan: null, plan_to_date: null, index: null, prior: null });
    const shown = at ?? now;
    const m = months[shown];
    const name = (i: number) => formatMonth(new Date(year, i, 1), culture);
    const letter = (i: number) => formatMonthLetter(new Date(year, i, 1), culture);
    const top = Math.max(1, ...months.flatMap((q) => [q.plan ?? 0, q.actual ?? 0, q.prior ?? 0]));
    const pct = (v: number | null) => `${(Math.max(0, v ?? 0) / top) * 100}%`;
    const toCome = shown > now;
    const euro = (v: number | null) => formatEuro(v, culture);
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt(Math.min(11, Math.max(0, shown + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const wait = waiting(result.data, "h-64");
    if (wait) return wait;

    const cell = (label: ReactNode, value: string, extra?: ReactNode) => (
        <p className="grid min-w-0 gap-0.5">
            <span className={`flex items-center gap-1.5 ${NOTE}`}>{label}</span>
            <span className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-numeric text-300 leading-300 font-bold whitespace-nowrap text-emphasis-foreground">{value}</span>
                {extra}
            </span>
        </p>
    );
    const tone = (v: number | null) => (v === null || v === 0 ? "text-muted-foreground" : v > 0 ? "text-good" : "text-bad");

    return (
        <>
            <div className="grid grid-cols-2 items-end gap-x-4 gap-y-2 rounded-xl bg-muted/60 px-4 py-3 sm:grid-cols-[8rem_repeat(3,minmax(0,1fr))]" aria-live="polite">
                <p className="col-span-2 grid gap-0.5 sm:col-span-1">
                    <span className="text-300 leading-300 font-bold text-emphasis-foreground">{name(shown)} {year}</span>
                    <span className={NOTE}>{toCome ? t.toCome : shown === now ? t.monthToDate : t.monthDone}</span>
                </p>
                {cell(<><Dot series="this" />{t.legendSales}</>, toCome ? "–" : euro(m.actual), !toCome && <span className="text-100 leading-100"><Percent value={m.index} base={m.plan_to_date} /></span>)}
                {cell(<><Dot series="plan" />{shown === now ? t.planToDate : t.monthPlan}</>, euro(shown === now ? m.plan_to_date : m.plan), shown === now && <span className={NOTE}>/ {euro(m.plan)}</span>)}
                {cell(<><Dot series="last" />{year - 1}</>, euro(m.prior))}
            </div>
            <div
                tabIndex={0}
                role="img"
                aria-label={months.map((q, i) => `${name(i)}: ${euro(q.actual)}, ${t.monthPlan} ${euro(q.plan)}, ${year - 1} ${euro(q.prior)}`).join(". ")}
                onKeyDown={onKey}
                onBlur={() => setAt(null)}
                onMouseLeave={() => setAt(null)}
                className="grid flex-1 grid-cols-[3.75rem_minmax(0,1fr)] grid-rows-[minmax(13rem,1fr)_auto] @xl:grid-rows-[auto_minmax(13rem,1fr)_auto] gap-x-2 gap-y-1.5 rounded-md text-[0.6875rem] leading-none text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="hidden text-right @xl:block">{t.vsPlan}</span>
                <span className="hidden @xl:flex">
                    {months.map((q, i) => (
                        <span key={i} className={`flex-1 text-center font-numeric font-semibold ${tone(q.index)}`}>{i > now || q.index === null ? "" : formatChange(q.index, culture)}</span>
                    ))}
                </span>
                <span className="flex flex-col justify-between text-right font-numeric">
                    <span>{formatShortEuro(top, culture)}</span>
                    <span>{formatShortEuro(top / 2, culture)}</span>
                    <span>{formatShortEuro(0, culture)}</span>
                </span>
                <span className="relative flex border-b border-strong-border">
                    {[0, 25, 50, 75].map((q) => <span key={q} className="pointer-events-none absolute inset-x-0 border-t border-border" style={{ top: `${q}%` }} aria-hidden="true" />)}
                    {months.map((q, i) => (
                        <span key={i} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} className={`relative flex-1 cursor-pointer rounded-md transition-colors ${i === shown ? "bg-hover" : ""}`}>
                            {q.prior !== null && <span className="absolute bottom-0 left-[10%] w-[16%] rounded-t-[3px] bg-last-year/45" style={{ height: pct(q.prior) }} />}
                            {q.plan !== null && <span className={`absolute bottom-0 left-[29%] w-[29%] rounded-t-[4px] ${i > now ? "border border-b-0 border-dashed border-plan bg-plan/10" : "bg-plan/70"}`} style={{ height: pct(q.plan) }} />}
                            {i <= now && q.actual !== null && <span className="absolute bottom-0 left-[61%] w-[29%] rounded-t-[4px] bg-this-year" style={{ height: pct(q.actual) }} />}
                        </span>
                    ))}
                </span>
                <span />
                <span className="flex">
                    {months.map((_, i) => <span key={i} className={`flex-1 text-center ${i === shown ? "font-bold text-foreground" : ""}`}><span className="@md:hidden">{letter(i)}</span><span className="hidden @md:inline">{name(i)}</span></span>)}
                </span>
            </div>
            <p className={`flex flex-wrap gap-x-4 gap-y-1 ${NOTE}`}>
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-last-year/45" aria-hidden="true" />{year - 1}</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-plan/70" aria-hidden="true" />{t.monthPlan}</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-this-year" aria-hidden="true" />{t.legendSales}</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] border border-dashed border-plan" aria-hidden="true" />{t.toCome}</span>
            </p>
        </>
    );
}
