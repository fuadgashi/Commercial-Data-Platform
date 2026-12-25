import { useMemo, useState, type ReactNode } from "react";
import { History, Search, Store, Target, X, type LucideIcon } from "lucide-react";
import type { Unit } from "@/queries/distributors/overview";

import { Bars, Dot, QueryError } from "@/features/contoso/parts";
import { Percent } from "@/features/contoso/profit-page";
import { SalesWeekChart } from "@/features/contoso/sales-week-chart";
import { valueRowsOf } from "@/features/contoso/week-rows";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatMonth, formatPercent, formatWhole, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection } from "@/queries";
import type { DistributorWeek, SalesRow } from "@/queries/distributors/overview";
import type { Period } from "@/queries/contoso/period";

import { CARD, HEAD, NOTE, ROW_BUTTON, TITLE } from "./shared";
import { useRows } from "./use-rows";

export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    return (
        <label className="flex items-center gap-1.5 rounded-full border border-strong-border px-2.5 py-1 focus-within:ring-2 focus-within:ring-ring">
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className="pointer-coarse:-my-1 pointer-coarse:min-h-11 min-w-0 flex-1 bg-transparent text-200 leading-200 text-foreground outline-none placeholder:text-muted-foreground" />
        </label>
    );
}

/** The chosen distributor, agent or representative as a pill, with a cross that returns to all of them (`all`). */
export function ChosenPill({ label, name, all, onClear }: { label: string; name: string; all: string; onClear: () => void }) {
    return (
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-signal/10 py-1 pr-1 pl-3 text-200 leading-200 font-semibold text-signal">
            <span className="truncate">{label}: {name}</span>
            <button type="button" onClick={onClear} aria-label={all} title={all} className="pointer-coarse:size-11 grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-signal/15 focus-visible:ring-2 focus-visible:ring-ring">
                <X className="size-3.5" aria-hidden="true" />
            </button>
        </span>
    );
}

/** The columns of numbers share one width: two on a phone, five from a tablet up. */
const SALES_GRID = "grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full md:grid-cols-[minmax(0,1fr)_repeat(5,5.25rem)] md:gap-x-4";

/** A line of the list beside the sales: the icon and the name, the value and its change; what it shows on hover. */
function SideLine({ icon: Icon, tone, label, value, tip, children }: { icon: LucideIcon; tone: string; label: string; value: string; tip: string; children: ReactNode }) {
    return (
        <>
            <dt className="flex min-w-0 items-center gap-2 text-muted-foreground" title={tip}><Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden="true" /><span className="truncate">{label}</span></dt>
            <dd className="text-right font-numeric font-semibold whitespace-nowrap text-foreground">{value}</dd>
            <dd className="text-right text-100 leading-100">{children}</dd>
        </>
    );
}

/** The words of a sales card: its title, the line under it, the head of the names, the name of the total and what its figures show. */
export interface BoardWords {
    title: string;
    pick: string;
    column: string;
    all: string;
    tipSales: string;
    tipPlan: string;
    /** The name of the row without one. */
    blank?: string;
}

/**
 * The sales card of both pages of Distributors, by distributor, by agent or by field representative: as the card
 * Sales of Partners, the sales large and beside them the plan to date, last year and the retailers that bought, each
 * with the change; the weeks of this year by month as on Items (`sales-week-chart.tsx`), where a week under the
 * pointer, or held by a tap, fills the figures and the pill beside the title names it; then one row per name with the
 * bars of the three, each amount, the changes, the retailers and the products sold. A tap on a row chooses it: the
 * weeks, titled with its name, read it alone; a second tap returns to all. The figures stay on the total, as the row
 * holds those of the chosen one; only a week under the pointer puts its week there. The name above the figures says whose
 * they are. The notes name a distributor whose file holds a month on one day, which the chart counts in the first week,
 * and the last day in the files when it comes before the end of the period.
 */
export function SalesBoard({ by, period, query, weeksQuery, w: t, chosen, onChoose, note, late, monthly, unit = "value" }: {
    /** The column of the query that holds the names. */
    by: "distributor" | "agent" | "fieldrep";
    period: Period;
    query: string;
    weeksQuery: string;
    w: BoardWords;
    chosen: string | null;
    onChoose: (name: string | null) => void;
    /** A line under a name and the colour before it. */
    note?: (name: string) => { text?: string; color?: string };
    late: Date | null;
    monthly: string;
    /** The unit of the amounts: euro, or packs. */
    unit?: Unit;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const year = new Date().getFullYear();
    const { rows, instead } = useRows<SalesRow>(query, "h-72");
    const list = rows.filter((r) => !r.is_total).map((r) => ({ ...r, name: r[by] ?? null }));
    // The figures stay on the total, as the table holds those of the chosen row
    const total = rows.find((r) => r.is_total);
    const share = chosen === null ? null : list.find((r) => r.name === chosen)?.share ?? null;
    const euro = (v: number | null) => (unit === "value" ? formatEuro(v, culture) : formatWhole(v, culture));
    const max = Math.max(1, ...list.flatMap((r) => [r.sales ?? 0, r.prior ?? 0, r.plan ?? 0]));

    const reach = late && late < period.to ? d.filesEnd(formatDate(late, culture)) : "";

    const [active, setActive] = useState<number | null>(null);
    const result = useSemanticModelQuery({ connection, query: weeksQuery });
    const weeks = useMemo(() => (result.data && result.data.status !== "error" ? rowsOf<DistributorWeek>(result.data) : null), [result.data]);
    const weekRows = useMemo(() => (weeks ? valueRowsOf(weeks) : null), [weeks]);
    // The week under the pointer, of the chosen row or of all, or the period of all
    const week = active === null ? null : weekRows?.[active] ?? null;
    const counts = week && active !== null ? weeks?.[active] : total;
    const shown = week ? { sales: week.sales, plan: week.plan, plan_index: week.plan_index, prior: week.prior, prior_index: week.sales_index } : total;
    const range = week?.from && week.to ? (week.from.getTime() === week.to.getTime() ? formatDate(week.from, culture) : `${formatDate(week.from, culture)} – ${formatDate(week.to, culture)}`) : "";
    const label = week
        ? `${formatMonth(new Date(period.from.getFullYear(), week.month - 1, 1), culture)} · ${w.weekOfMonth} ${week.week_month} · ${range}${week.current ? ` · ${w.weekSoFar}` : ""}`
        : `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;
    const change = (value: number | null, base: number | null, sales: number | null) => sales !== null && base !== null && <Percent value={value} base={base} />;

    return (
        <section className={`${CARD} gap-5`} aria-label={t.title}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div>
                    <h2 className={TITLE}>{t.title}</h2>
                    <p className={NOTE}>{t.pick}</p>
                </div>
                <span className={`truncate rounded-full px-2.5 py-1 text-100 leading-100 font-semibold ${week ? "bg-signal/10 text-signal" : "bg-muted text-muted-foreground"}`} aria-live="polite">{label}</span>
            </div>
            {instead ?? (!total || !shown || !counts ? <p className="text-200 leading-200 text-muted-foreground">{d.noSales}</p> : (
                <>
                    <div className="flex flex-wrap items-center gap-x-12 gap-y-4" aria-live="polite">
                        <div className="grid gap-0.5">
                            <p className={`${NOTE} font-semibold`}>{(week && chosen) ?? t.all}</p>
                            <p className="font-numeric text-hero-900 leading-hero-900 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground" title={t.tipSales}>{euro(shown.sales)}</p>
                        </div>
                        <dl className="grid grid-cols-[auto_auto_4rem] items-center gap-x-6 gap-y-2.5 text-200 leading-200">
                            <SideLine icon={Target} tone="text-plan" label={week ? w.plan : w.planToDate} value={euro(shown.plan)} tip={t.tipPlan}>{change(shown.plan_index, shown.plan, shown.sales)}</SideLine>
                            <SideLine icon={History} tone="text-last-year" label={`${year - 1}`} value={euro(shown.prior)} tip={w.sameDaysHint}>{change(shown.prior_index, shown.prior, shown.sales)}</SideLine>
                            <SideLine icon={Store} tone="text-brand-foreground" label={d.retailers} value={formatWhole(counts.retailers, culture)} tip={d.tipRetailers}>{change(counts.retailers_index, counts.retailers_prior, counts.retailers)}</SideLine>
                        </dl>
                    </div>
                    {result.data?.status === "error" ? <QueryError message={result.data.error.message} /> : (
                        <div className="grid gap-2">
                            <h3 className={`flex flex-wrap items-baseline gap-x-2 ${HEAD}`} aria-live="polite">
                                {d.weeks}
                                {chosen !== null && <span className="text-200 leading-200 font-bold text-signal">{chosen}</span>}
                                {share !== null && <span className="font-normal" title={d.tipShare}><span className="font-numeric font-semibold text-foreground">{formatPercent(share, culture)}</span> {d.ofSales}</span>}
                            </h3>
                            <SalesWeekChart rows={weekRows} period={period} active={active} onActive={setActive} />
                        </div>
                    )}
                    <div className="flex flex-1 flex-col">
                        <div className={`${SALES_GRID} items-end border-b border-strong-border px-2 pb-2 ${HEAD}`}>
                            <span>{t.column}</span>
                            <span className="flex items-center justify-end gap-1.5"><Dot series="this" />{year}</span>
                            <span className="flex items-center justify-end gap-1.5"><Dot series="plan" />{w.plan}</span>
                            <span className="hidden items-center justify-end gap-1.5 md:flex"><Dot series="last" />{year - 1}</span>
                            <span className="hidden text-right md:block">{d.retailers}</span>
                            <span className="hidden text-right md:block">{d.productsSoldHead}</span>
                        </div>
                        <ul className="grid flex-1 auto-rows-fr">
                            {list.map((r) => {
                                const isChosen = chosen !== null && chosen === r.name;
                                const extra = r.name === null ? undefined : note?.(r.name);
                                return (
                                <li key={r.name ?? ""} className="border-b border-border last:border-b-0">
                                    <button type="button" aria-pressed={isChosen} disabled={r.name === null} onClick={() => onChoose(isChosen ? null : r.name)} className={`pointer-coarse:min-h-11 ${SALES_GRID} ${ROW_BUTTON} h-full py-2 text-200 leading-200 ${isChosen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}>
                                        <span className="grid min-w-0 gap-1.5">
                                            <span className="flex min-w-0 items-center gap-1.5">
                                                {extra?.color && <span className="size-2.5 shrink-0 rounded-full" style={{ background: extra.color }} aria-hidden="true" />}
                                                <span className={`shrink-0 truncate ${isChosen ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"} ${extra ? "" : "max-w-full"}`}>{r.name ?? t.blank ?? w.filterBlank}</span>
                                                {extra?.text && <span className={`truncate ${NOTE}`} title={extra.text}>{extra.text}</span>}
                                            </span>
                                            <Bars f={r} max={max} withPlan open={isChosen} />
                                        </span>
                                        <span className="grid text-right font-numeric font-semibold whitespace-nowrap text-foreground">
                                            {euro(r.sales)}
                                            {r.sales !== null && r.prior !== null && <span className="text-[10px] leading-3 md:hidden"><Percent value={r.prior_index} base={r.prior} /></span>}
                                        </span>
                                        <span className="grid text-right font-numeric whitespace-nowrap text-foreground">
                                            {euro(r.plan)}
                                            {r.sales !== null && r.plan !== null && <span className="text-[10px] leading-3"><Percent value={r.plan_index} base={r.plan} /></span>}
                                        </span>
                                        <span className="hidden text-right font-numeric whitespace-nowrap text-foreground md:grid">
                                            {euro(r.prior)}
                                            {r.sales !== null && r.prior !== null && <span className="text-[10px] leading-3"><Percent value={r.prior_index} base={r.prior} /></span>}
                                        </span>
                                        <span className="hidden text-right font-numeric text-foreground md:grid">
                                            {formatWhole(r.retailers, culture)}
                                            {r.retailers !== null && r.retailers_prior !== null && <span className="text-[10px] leading-3"><Percent value={r.retailers_index} base={r.retailers_prior} /></span>}
                                        </span>
                                        <span className="hidden text-right font-numeric text-foreground md:block">{formatWhole(r.products, culture)}</span>
                                    </button>
                                </li>
                                );
                            })}
                        </ul>
                    </div>
                    {(reach || monthly) && <p className={NOTE}>{[reach, monthly && d.monthlyFile(monthly)].filter(Boolean).join(" ")}</p>}
                </>
            ))}
        </section>
    );
}
