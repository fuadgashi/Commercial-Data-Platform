import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, History, Scale, Store, Target, TrendingUp, Wallet, X } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatDate, formatEuro, formatMonth, formatPercent, formatShortEuro, formatWhole, shortItemNames, splitItemName, toModelDate, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, contosoPartners, contosoSalesWeeks } from "@/queries";
import type { Filters } from "@/queries/contoso/filters";
import type { PartnerBridge, PartnerKpis, PartnerRow, PartnerSellOutWeek, PartnerStock, PartnerYearMonth, RetailerSales, ProductMover } from "@/queries/contoso/partners";
import type { Period } from "@/queries/contoso/period";
import { HowText, Lines, Ring } from "./figure-panel";
import { Bars, Dot, QueryError, Skeleton, Tag, type Series } from "./parts";
import { PeriodBar } from "./period-picker";
import { SalesWeekChart } from "./sales-week-chart";
import { weekRowsOf } from "./week-rows";

/** The day of a date the model returns, at midnight in the viewer's time zone. */
function dayOf(value: unknown): Date | null {
    const moment = toModelDate(value);
    if (!moment || Number.isNaN(moment.getTime())) return null;
    return new Date(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate());
}

// ---------------------------------------------------------------------------------------------
// The panels at the top

interface MonthPoint {
    actual: number | null;
    prior: number | null;
    index: number | null;
}

const NO_POINT: MonthPoint = { actual: null, prior: null, index: null };

/** The head of a panel at the top. */
const PANEL_HEAD = "text-100 leading-100 font-bold uppercase tracking-[0.06em] text-muted-foreground";

/** A panel at the top. */
const PANEL = "grid content-start gap-3 rounded-card border border-border bg-card px-4 py-3.5";

/** A panel that takes the rest of the height of its column. */
const PANEL_REST = "flex flex-1 flex-col gap-3 rounded-card border border-border bg-card px-4 py-3.5";

/**
 * The 12 months of this year, short: for each, the same month last year as a wide light bar, this
 * year as a dark bar inside it, on one scale. The line over the chart shows one month in full, this
 * year and last year with the change: this month, or the month under the pointer, the tap or, once the chart has the focus, the
 * arrow keys.
 */
function YearChart({ months, pick }: { months: PartnerYearMonth[] | null; pick: (m: PartnerYearMonth) => MonthPoint }) {
    const { culture } = useViewer();
    const [at, setAt] = useState<number | null>(null);
    if (!months) return <div className="h-32 animate-pulse rounded-xl bg-hover" aria-busy="true" />;

    const today = new Date();
    const year = today.getFullYear();
    const byKey = new Map(months.map((m) => [m.year_month_key, m]));
    const points = Array.from({ length: 12 }, (_, i) => {
        const m = byKey.get(year * 100 + i + 1);
        return m ? pick(m) : NO_POINT;
    });
    const max = Math.max(1, ...points.flatMap((q) => [q.actual ?? 0, q.prior ?? 0]));
    const pct = (v: number | null) => `${(Math.max(0, v ?? 0) / max) * 100}%`;
    const shown = at ?? today.getMonth();
    const p = points[shown];
    const name = (i: number) => formatMonth(new Date(year, i, 1), culture);
    const euro = (v: number | null) => formatEuro(v, culture, true);
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt((i) => Math.min(11, Math.max(0, (i ?? shown) + (e.key === "ArrowRight" ? 1 : -1))));
    };

    return (
        <div className="grid gap-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-100 leading-100 text-muted-foreground" aria-live="polite">
                <span className="font-bold text-emphasis-foreground">{name(shown)} {year}</span>
                <span className="inline-flex items-baseline gap-1"><Dot series="this" /><span className="font-numeric font-semibold text-foreground">{euro(p.actual)}</span></span>
                <span className="inline-flex items-baseline gap-1">
                    <Dot series="last" /><span className="font-numeric text-foreground">{euro(p.prior)}</span>
                    <Tag value={p.index} base={p.prior} label={`${year - 1}: ${formatEuro(p.prior, culture)}`} />
                </span>
            </div>
            <div
                tabIndex={0}
                role="img"
                aria-label={points.map((q, i) => `${name(i)}: ${formatEuro(q.actual, culture)}, ${year - 1} ${formatEuro(q.prior, culture)}`).join("; ")}
                onKeyDown={onKey}
                onBlur={() => setAt(null)}
                onMouseLeave={() => setAt(null)}
                className="flex h-24 items-stretch gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {points.map((q, i) => (
                    <span
                        key={i}
                        onMouseEnter={() => setAt(i)}
                        onClick={() => setAt(at === i ? null : i)}
                        className={`relative flex-1 cursor-pointer rounded-sm ${i === shown ? "bg-hover" : ""} ${i > today.getMonth() ? "opacity-60" : ""}`}
                    >
                        <span className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-last-year/70" style={{ height: pct(q.prior) }} />
                        {q.actual !== null && <span className="absolute inset-x-[22%] bottom-0 rounded-t-[3px] bg-this-year" style={{ height: pct(q.actual) }} />}
                    </span>
                ))}
            </div>
            <div className="flex gap-1 text-[0.625rem] leading-none text-muted-foreground" aria-hidden="true">
                {points.map((_, i) => (
                    <span key={i} className={`flex-1 text-center ${i === shown ? "font-semibold text-foreground" : ""}`}>{name(i)}</span>
                ))}
            </div>
        </div>
    );
}

/** A change as quiet text, green above and red below, right-aligned so the changes line up, as on Items. */
function QuietChange({ value, base, title }: { value: number | null; base: number | null; title: string }) {
    const { culture } = useViewer();
    if (value === null || !base) return <span />;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-good" : "text-bad";
    return (
        <span className={`whitespace-nowrap font-numeric text-100 leading-100 font-semibold ${tone}`} title={title}>
            {formatChange(value, culture)}
        </span>
    );
}

/** A figure inside a line of facts: the number strong, its words muted. */
function Fact({ value, text, title }: { value: string; text: string; title?: string }) {
    return (
        <span title={title}>
            <span className="font-numeric font-semibold text-foreground">{value}</span> {text}
        </span>
    );
}

/**
 * Sales, Contoso's own sales, as the card of Items: an icon and the name, the period or the
 * week under the pointer in a pill, the value in full and large, and close beside it the plan to
 * date and the same days last year, named by the model, or a week's same week last year, as one
 * aligned list, each in full with the change as quiet text; under them the
 * retailers as a snapshot with an icon, the distributors' sales to them in full against the same
 * days or the same week last year, the retailers that bought with the change and the share sold
 * on, the figures apart with thin lines between them, each number at a steady width; then the
 * weeks of this year as on Items (`sales-week-chart.tsx`). A week under the pointer, or held by
 * a tap, puts its own figures in the head and the line of the retailers, with a note on hover that
 * Proseware's month counts in its first week; off the chart, the period again.
 */
function SalesPanel({ k, weeks, sellOutWeeks, period }: { k: PartnerKpis; weeks: contosoSalesWeeks.SalesWeek[] | null; sellOutWeeks: PartnerSellOutWeek[] | null; period: Period }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [active, setActive] = useState<number | null>(null);
    const rows = useMemo(() => (weeks ? weekRowsOf(weeks, "value") : null), [weeks]);
    const week = active === null || !rows ? null : rows[active] ?? null;
    const year = new Date().getFullYear();
    const lastYear = `${year - 1}`;
    // The period stands against the same days last year, a week against the same week
    const priorLabel = week ? lastYear : k.same_days_label ?? lastYear;

    const shown = week
        ? { sales: week.sales, prior: week.prior, index: week.sales_index, plan: week.plan, planIndex: week.plan_index }
        : { sales: k.sales, prior: k.sales_prior, index: k.sales_index, plan: k.sales_plan, planIndex: k.sales_plan_index };
    const so = week ? sellOutWeeks?.find((s) => s.month === week.month && s.week_month === week.week_month) ?? null : null;
    const retailer = week
        ? { sell_out: so?.sell_out ?? null, prior: so?.sell_out_prior ?? null, index: so?.sell_out_index ?? null, retailers: so?.retailers ?? null, retailersPrior: so?.retailers_prior ?? null, retailersIndex: so?.retailers_index ?? null, through: so?.sell_through ?? null }
        : { sell_out: k.sell_out, prior: k.sell_out_prior, index: k.sell_out_index, retailers: k.retailers, retailersPrior: k.retailers_prior, retailersIndex: k.retailers_index, through: k.sell_through };
    const range = week?.from && week.to
        ? week.from.getTime() === week.to.getTime() ? formatDate(week.from, culture) : `${formatDate(week.from, culture)} – ${formatDate(week.to, culture)}`
        : "";
    const weekMonth = week ? formatMonth(new Date(period.from.getFullYear(), week.month - 1, 1), culture) : "";
    const label = week
        ? `${weekMonth} · ${w.weekOfMonth} ${week.week_month} · ${range}${week.current ? ` · ${w.weekSoFar}` : ""}`
        : `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;

    return (
        <section className={PANEL} aria-label={w.kpiSales}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2.5 text-300 leading-300 font-bold text-emphasis-foreground" title={w.hintPartnerSales}>
                    <span className="grid size-9 place-items-center rounded-xl bg-muted text-brand-foreground"><TrendingUp className="size-4.5" aria-hidden="true" /></span>
                    {w.kpiSales}
                </h2>
                {/* What the figures show: the period, or the week under the pointer */}
                <span className={`truncate rounded-full px-2.5 py-1 text-100 leading-100 font-semibold ${week ? "bg-signal/10 text-signal" : "bg-muted text-muted-foreground"}`} aria-live="polite">{label}</span>
            </div>

            {/* The sales in full, and beside them the plan to date and the same days last year as one aligned list */}
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                <p className="font-numeric text-hero-900 leading-hero-900 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground" aria-live="polite">{formatEuro(shown.sales, culture)}</p>
                <dl className="grid grid-cols-[auto_auto_4rem] items-center gap-x-4 gap-y-2 text-200 leading-200" aria-live="polite">
                    <dt className="flex min-w-0 items-center gap-2 text-muted-foreground" title={w.hintPartnerPlan}>
                        <Target className="size-3.5 shrink-0 text-plan" aria-hidden="true" /><span className="truncate">{week ? w.plan : w.planToDate}</span>
                    </dt>
                    <dd className="whitespace-nowrap text-right font-numeric font-semibold text-foreground">{formatEuro(shown.plan, culture)}</dd>
                    <dd className="text-right"><QuietChange value={shown.planIndex} base={shown.plan} title={week ? w.plan : w.planToDate} /></dd>

                    <dt className="flex min-w-0 items-center gap-2 text-muted-foreground" title={week ? undefined : w.sameDaysHint}>
                        <History className="size-3.5 shrink-0 text-last-year" aria-hidden="true" /><span className="truncate">{priorLabel}</span>
                    </dt>
                    <dd className="whitespace-nowrap text-right font-numeric font-semibold text-foreground">{formatEuro(shown.prior, culture)}</dd>
                    <dd className="text-right"><QuietChange value={shown.index} base={shown.prior} title={priorLabel} /></dd>
                </dl>
            </div>

            {/* The retailers as a snapshot, under the figures, so the chart keeps its room */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-border pt-3 text-100 leading-100 text-muted-foreground" title={`${w.hintPartnerSellOut}\n${w.hintWeekSellOut}`} aria-live="polite">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                    <span className="grid size-7 place-items-center rounded-lg bg-muted text-brand-foreground"><Store className="size-3.5" aria-hidden="true" /></span>
                    {w.colSellOut}{week ? ` · ${weekMonth}, ${w.weekOfMonth.toLocaleLowerCase(culture)} ${week.week_month}` : ""}
                </span>
                <span aria-hidden="true" className="h-3.5 w-px self-center bg-border" />
                <span className="inline-flex items-baseline gap-2" title={`${lastYear}: ${formatEuro(retailer.prior, culture)}`}>
                    <span className="inline-block min-w-[6.5rem] text-right font-numeric font-semibold text-foreground">{formatEuro(retailer.sell_out, culture)}</span>
                    <span className="inline-block min-w-[3.75rem]"><Tag value={retailer.index} base={retailer.prior} label={`${lastYear}: ${formatEuro(retailer.prior, culture)}`} /></span>
                </span>
                {retailer.retailers !== null && (
                    <>
                        <span aria-hidden="true" className="h-3.5 w-px self-center bg-border" />
                        <span className="inline-flex items-baseline gap-2" title={`${lastYear}: ${formatWhole(retailer.retailersPrior, culture)}`}>
                            <span className="inline-block min-w-[6.5rem] text-right"><Fact value={formatWhole(retailer.retailers, culture)} text={w.colRetailers.toLocaleLowerCase(culture)} /></span>
                            <span className="inline-block min-w-[3.75rem]"><Tag value={retailer.retailersIndex} base={retailer.retailersPrior} label={`${lastYear}: ${formatWhole(retailer.retailersPrior, culture)}`} /></span>
                        </span>
                    </>
                )}
                {retailer.through !== null && (
                    <>
                        <span aria-hidden="true" className="h-3.5 w-px self-center bg-border" />
                        <Fact value={formatPercent(retailer.through, culture)} text={w.soldOn} />
                    </>
                )}
            </div>
            <SalesWeekChart rows={rows} period={period} active={active} onActive={setActive} />
        </section>
    );
}

/** A side panel from the right from a tablet up, a sheet from the bottom on a phone, as `item-panel.tsx`; it closes on the cross, on Escape or on a tap outside it. */
export function SidePanel({ open, title, subtitle, onClose, children }: { open: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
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
            aria-label={title}
            onClose={onClose}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className={[
                "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-2xl",
                "transition-[translate,display,overlay] transition-discrete duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
                "max-md:translate-y-full max-md:open:translate-y-0 max-md:starting:open:translate-y-full",
                "md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-h-dvh md:w-[28rem] md:rounded-none md:rounded-l-2xl",
                "md:translate-x-full md:open:translate-x-0 md:starting:open:translate-x-full",
                "backdrop:bg-black/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-300",
                "open:backdrop:bg-black/40 starting:open:backdrop:bg-black/0",
                "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
            ].join(" ")}
        >
            <div className="flex flex-col gap-5 p-5">
                <span className="mx-auto -mt-2 h-1 w-10 rounded-full bg-strong-border md:hidden" aria-hidden="true" />
                <header className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="truncate text-300 leading-300 font-bold text-emphasis-foreground" title={title}>{title}</h2>
                        {subtitle && <p className="text-100 leading-100 text-muted-foreground">{subtitle}</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label={w.close} className="grid size-8 pointer-coarse:size-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
                        <X className="size-4" aria-hidden="true" />
                    </button>
                </header>
                {children}
            </div>
        </dialog>
    );
}

/** The last value that was not null, kept for the slide out of a side panel after the value is cleared. */
function useHeld<T>(value: T | null): T | null {
    const [held, setHeld] = useState<T | null>(value);
    if (value !== null && value !== held) setHeld(value);
    useEffect(() => {
        if (value !== null) return;
        const timer = setTimeout(() => setHeld(null), EXIT_MS);
        return () => clearTimeout(timer);
    }, [value]);
    return held;
}

const EXIT_MS = 320;

/** A section of a side panel with its title. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="grid gap-2.5 border-t border-border pt-4 first-of-type:border-t-0 first-of-type:pt-0">
            <h3 className={PANEL_HEAD}>{title}</h3>
            {children}
        </section>
    );
}

/** A change as a pill, green up and red down, or the other way round where a rise is bad, as on Items and Sales. */
function ChangePill({ value, base, upIsBad, title }: { value: number | null; base: number | null; upIsBad?: boolean; title: string }) {
    const { culture } = useViewer();
    if (value === null || !base) return <span />;
    const good = upIsBad ? value < 0 : value > 0;
    const tone = value === 0 ? "bg-muted text-muted-foreground" : good ? "bg-good/10 text-good" : "bg-bad/10 text-bad";
    return (
        <span className={`justify-self-end whitespace-nowrap rounded-full px-2 py-0.5 font-numeric text-100 leading-100 font-semibold md:justify-self-center ${tone}`} title={title}>
            {formatChange(value, culture)}
        </span>
    );
}

/** The change against last year in words, green when it is good and red when it is bad, with last year's amount on hover. */
function AgainstLastYear({ index, prior, upIsBad = false }: { index: number | null; prior: number | null; upIsBad?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    if (index === null || !prior) return null;
    const lastYear = `${new Date().getFullYear() - 1}`;
    const good = upIsBad ? index < 0 : index > 0;
    const tone = index === 0 ? "text-muted-foreground" : good ? "text-good" : "text-bad";
    return (
        <span className="text-200 leading-200 whitespace-nowrap text-muted-foreground" title={`${lastYear}: ${formatEuro(prior, culture)}`}>
            <span className={`font-numeric font-semibold ${tone}`}>{formatChange(index, culture)}</span> {w.against} {lastYear}
        </span>
    );
}

/** The side panel a row of Payments and balance opens. */
type MoneyPanelKey = "payments" | "debt";

/**
 * Payments and balance, only what matters at a glance, in two rows that share the height of the panel,
 * so the panel matches Sales beside it. Each row has its amount in large with the change against last
 * year as a pill, red when the balance rises, and under them two tiles over the whole width: for the
 * payments received in the period, or a sentence when the period holds none, the same days last year
 * and the days since the last payment; for the balance at the end of the period, the same day last year
 * and the days of sales outstanding. A tap on a row opens its side panel, which holds the rest.
 */
function MoneyTable({ k, onOpen }: { k: PartnerKpis; onOpen: (key: MoneyPanelKey) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const lastYear = `${new Date().getFullYear() - 1}`;
    const rows = [
        {
            key: "payments" as MoneyPanelKey, icon: Wallet, title: w.kpiPayments, value: k.payments, prior: k.payments_prior, index: k.payments_index, upIsBad: false,
            empty: k.payments === null ? w.noPaymentsInPeriod : null,
            other: { label: w.daysSincePayment, value: formatWhole(k.days_since_payment, culture), hint: undefined },
        },
        {
            key: "debt" as MoneyPanelKey, icon: Scale, title: w.kpiBalance, value: k.balance, prior: k.balance_prior, index: k.balance_index, upIsBad: true, empty: null,
            other: { label: w.dso, value: k.dso === null ? "–" : `${formatWhole(k.dso, culture)} ${w.days}`, hint: w.hintDso },
        },
    ];
    return (
        <section className="flex flex-col gap-1 rounded-card border border-border bg-card px-4 py-3.5" aria-label={w.moneyHead}>
            <h2 className={PANEL_HEAD}>{w.moneyHead}</h2>
            <ul className="flex flex-1 flex-col">
                {rows.map((r) => (
                    <li key={r.key} className="flex flex-1 border-b border-border py-2 last:border-b-0">
                        <button
                            type="button"
                            onClick={() => onOpen(r.key)}
                            aria-haspopup="dialog"
                            className="pointer-coarse:min-h-11 grid w-full content-center gap-2.5 rounded-lg py-2 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                            <span className="flex items-center gap-2.5">
                                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-brand-foreground"><r.icon className="size-3.5" aria-hidden="true" /></span>
                                <span className="min-w-0 flex-1 truncate text-200 leading-200 font-semibold text-foreground">{r.title}</span>
                                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </span>
                            {r.empty ? (
                                <span className="text-200 leading-200 text-muted-foreground">{r.empty}</span>
                            ) : (
                                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className={`${PANEL_BIG} whitespace-nowrap`}>{formatEuro(r.value, culture)}</span>
                                    <ChangePill value={r.index} base={r.prior} upIsBad={r.upIsBad} title={w.changeHint} />
                                </span>
                            )}
                            <span className="grid grid-cols-2 gap-2">
                                <MoneyTile label={lastYear} value={formatEuro(r.prior, culture)} hint={w.sameDaysHint} />
                                <MoneyTile {...r.other} />
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** A tile of Payments and balance: its label over its value, on a quiet ground. */
function MoneyTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <span className="grid min-w-0 content-start gap-0.5 rounded-lg bg-muted px-3 py-2" title={hint}>
            <span className="text-100 leading-100 text-muted-foreground first-letter:uppercase">{label}</span>
            <span className="font-numeric text-300 leading-300 font-semibold whitespace-nowrap text-foreground">{value}</span>
        </span>
    );
}

const PANEL_BIG = "font-numeric text-500 leading-500 font-bold tracking-tight text-emphasis-foreground";

/**
 * The side panel of Payment: the payments of the period with the change against the same days last
 * year, or a sentence when the period holds none; as in the side panel of Sales, How it is calculated in
 * plain words and the calculation for the period, the collection rate as a ring with its formula; a
 * line each for the same days last year, the last payment up to the end of the period with its
 * amount, and the days since; and the 12 months of this year against last year, read only while the
 * panel is open.
 */
function PaymentsSidePanel({ open, k, period, filters, onClose }: { open: boolean; k: PartnerKpis | undefined; period: Period; filters: Filters; onClose: () => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const shown = useHeld(open ? true : null);
    const year = useSemanticModelQuery({ connection, query: shown ? contosoPartners.yearMonthsQuery(filters) : "" });
    const lastYear = `${new Date().getFullYear() - 1}`;
    const lastDay = k ? dayOf(k.last_payment_date) : null;
    const lines = k ? [
        { label: lastYear, value: formatEuro(k.payments_prior, culture) },
        { label: w.lastPayment, value: `${lastDay ? formatDate(lastDay, culture, true) : "–"}${k.last_payment_value !== null ? ` · ${formatEuro(k.last_payment_value, culture)}` : ""}` },
        ...(k.days_since_payment !== null ? [{ label: w.daysSincePayment, value: formatWhole(k.days_since_payment, culture) }] : []),
    ] : [];
    return (
        <SidePanel open={open} title={w.kpiPayments} subtitle={`${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`} onClose={onClose}>
            {shown && k && (
                <>
                    <section className="grid gap-4">
                        {k.payments === null ? (
                            <p className="text-200 leading-200 text-muted-foreground">{w.noPaymentsInPeriod}</p>
                        ) : (
                            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                <span className={`${PANEL_BIG} whitespace-nowrap`}>{formatEuro(k.payments, culture)}</span>
                                <AgainstLastYear index={k.payments_index} prior={k.payments_prior} />
                            </p>
                        )}
                        <div className="grid gap-2">
                            <h3 className={PANEL_HEAD}>{w.figureHow}</h3>
                            <HowText text={w.descPayments} />
                        </div>
                        {k.collection_rate !== null && (
                            <div className="grid gap-2">
                                <h3 className={PANEL_HEAD}>{w.figureParts}</h3>
                                <Ring share={k.collection_rate} label={w.partCollectionRate} sub={w.partCollectionFormula} />
                            </div>
                        )}
                        <dl className="text-200 leading-200">
                            {lines.map((l) => (
                                <div key={l.label} className="flex items-baseline justify-between gap-3 border-b border-border py-2 last:border-b-0">
                                    <dt className="text-muted-foreground first-letter:uppercase">{l.label}</dt>
                                    <dd className="text-right font-numeric font-semibold text-foreground">{l.value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                    <Block title={w.monthByMonth}>
                        {year.data?.status === "error" ? (
                            <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={year.data.error.message} /></p>
                        ) : (
                            <YearChart months={year.data ? rowsOf<PartnerYearMonth>(year.data) : null} pick={(m) => ({ actual: m.payments, prior: m.payments_prior, index: m.payments_index })} />
                        )}
                    </Block>
                </>
            )}
        </SidePanel>
    );
}

/**
 * The side panel of Balance owed, as the one of Payment: the balance at the end of the period with the change
 * against the same day last year; How it is calculated in plain words and the calculation for the period, the
 * balance at the start and how much it moved, which add up to the balance; a line each for the same day
 * last year, the days of sales outstanding and the balance in credit, the last two with what they mean;
 * and the bar by age with each band's amount and the share over 90 days.
 */
function DebtSidePanel({ open, k, period, onClose }: { open: boolean; k: PartnerKpis | undefined; period: Period; onClose: () => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const shown = useHeld(open ? true : null);
    const lastYear = `${new Date().getFullYear() - 1}`;
    const tones = ["bg-good/60", "bg-plan/70", "bg-bad/50", "bg-bad"];
    const ages = k ? [k.age_0_30, k.age_31_60, k.age_61_90, k.age_over_90] : [];
    const change = k?.balance_change ?? 0;
    const lines = k ? [
        { label: lastYear, note: null, value: formatEuro(k.balance_prior, culture) },
        { label: w.dso, note: w.noteDso, value: k.dso === null ? "–" : `${formatWhole(k.dso, culture)} ${w.days}` },
        { label: w.inCredit, note: w.noteInCredit, value: formatEuro(k.in_credit, culture) },
    ] : [];
    return (
        <SidePanel open={open} title={w.kpiBalance} subtitle={`${formatDate(period.to, culture, true)}`} onClose={onClose}>
            {shown && k && (
                <>
                    <section className="grid gap-4">
                        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <span className={`${PANEL_BIG} whitespace-nowrap`}>{formatEuro(k.balance, culture)}</span>
                            <AgainstLastYear index={k.balance_index} prior={k.balance_prior} upIsBad />
                        </p>
                        <div className="grid gap-2">
                            <h3 className={PANEL_HEAD}>{w.figureHow}</h3>
                            <HowText text={w.descBalance} />
                        </div>
                        <div className="grid gap-2">
                            <h3 className={PANEL_HEAD}>{w.figureParts}</h3>
                            <Lines
                                lines={[
                                    { label: w.partBalanceStart, value: formatEuro(k.balance_start, culture) },
                                    { label: change < 0 ? w.balanceFell : w.balanceRose, value: formatEuro(Math.abs(change), culture), sign: change < 0 ? "−" : "+", tone: change < 0 ? "good" : change > 0 ? "bad" : undefined },
                                    { label: w.kpiBalance, value: formatEuro(k.balance, culture), sign: "=", strong: true },
                                ]}
                            />
                        </div>
                        <dl className="text-200 leading-200">
                            {lines.map((l) => (
                                <div key={l.label} className="flex items-baseline justify-between gap-3 border-b border-border py-2 last:border-b-0">
                                    <dt className="grid text-muted-foreground">
                                        {l.label}
                                        {l.note && <span className="text-100 leading-100">{l.note}</span>}
                                    </dt>
                                    <dd className="text-right font-numeric font-semibold whitespace-nowrap text-foreground">{l.value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                    <Block title={w.debtByAge}>
                        <AgeBar ages={ages} className="h-2.5" />
                        <div className="grid grid-cols-4 gap-2">
                            {AGE_BANDS.map((band, i) => (
                                <span key={band} className="grid gap-0.5">
                                    <span className="inline-flex items-center gap-1 text-100 leading-100 text-muted-foreground"><span className={`size-2 rounded-[2px] ${tones[i]}`} />{band}</span>
                                    <span className="font-numeric text-200 leading-200 font-semibold text-foreground">{formatShortEuro(ages[i], culture)}</span>
                                </span>
                            ))}
                        </div>
                        <p className="text-100 leading-100 text-muted-foreground"><Fact value={formatPercent(k.over_90, culture)} text={w.over90} /></p>
                    </Block>
                </>
            )}
        </SidePanel>
    );
}

/** Bars from a centre line at zero, a fall to the left in red and a rise to the right in green, each with its label and amount. */
function Diverging({ rows }: { rows: { key: string; label: string; value: number | null; hint?: string }[] }) {
    const { culture } = useViewer();
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.value ?? 0)));
    return (
        <div className="grid gap-1.5">
            {rows.map((r) => {
                const v = r.value ?? 0;
                const share = `${(Math.abs(v) / max) * 50}%`;
                return (
                    <div key={r.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5.5rem] items-center gap-3" title={r.hint ?? `${r.label}: ${formatEuro(r.value, culture)}`}>
                        <span className="truncate text-200 leading-200 text-foreground">{r.label}</span>
                        <span className="relative block h-3" aria-hidden="true">
                            <span className="absolute inset-y-[-3px] left-1/2 w-px bg-strong-border" />
                            {v !== 0 && <span className={`absolute inset-y-0 rounded-[3px] ${v < 0 ? "bg-bad" : "bg-good"}`} style={v < 0 ? { right: "50%", width: share, minWidth: 2 } : { left: "50%", width: share, minWidth: 2 }} />}
                        </span>
                        <span className={`text-right font-numeric text-200 leading-200 font-semibold ${v < 0 ? "text-bad" : v > 0 ? "text-good" : "text-muted-foreground"}`}>
                            {r.value === null ? "–" : `${v > 0 ? "+" : ""}${formatEuro(r.value, culture, true)}`}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

/**
 * Why Contoso's own sales moved against the same days last year: a sentence with the change; Why?,
 * the part from more or fewer packs and the part from a lower or higher price per pack as bars from
 * zero, which add up to the change, each worded by its sign and explained on hover; and in the
 * head the partners that are new and that were lost. For a partner that is no distributor (`products`),
 * which has no panel To retailers, the panel takes the whole column and shows the products that moved
 * Contoso's sales to the partner the most.
 */
function WhyPanel({ k, period, filters, products }: { k: PartnerKpis | undefined; period: Period; filters: Filters; products: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const bridge = useSemanticModelQuery({ connection, query: contosoPartners.bridgeQuery(period, filters) });
    const b = rowsOf<PartnerBridge>(bridge.data)[0];
    const lastYear = `${new Date().getFullYear() - 1}`;
    return (
        <section className={products ? PANEL_REST : PANEL} aria-label={w.whyHead}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className={PANEL_HEAD}>{w.whyHead}</h2>
                {b && (b.new !== null || b.lost !== null) && (
                    <p className="flex flex-wrap gap-x-3 text-100 leading-100 text-muted-foreground">
                        <Fact value={formatWhole(b.new ?? 0, culture)} text={`${w.partnersCount} ${w.newWord}`} />
                        <Fact value={formatWhole(b.lost ?? 0, culture)} text={`${w.partnersCount} ${w.lostWord}`} />
                    </p>
                )}
            </div>
            {bridge.data?.status === "error" ? (
                <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={bridge.data.error.message} /></p>
            ) : !b ? (
                <div className="h-24 animate-pulse rounded-md bg-hover" aria-busy="true" />
            ) : (
                <>
                    {b.change !== null && (
                        <p className="flex flex-wrap items-baseline gap-x-2 text-300 leading-300 text-foreground">
                            <span className="font-semibold">{b.change < 0 ? w.salesFell : w.salesRose}</span>
                            <span className="font-numeric font-bold text-emphasis-foreground">{formatEuro(Math.abs(b.change), culture, true)}</span>
                            {k && <Tag value={k.sales_index} base={k.sales_prior} label={`${lastYear}: ${formatEuro(k.sales_prior, culture)}`} />}
                            <span className="text-200 leading-200 text-muted-foreground">{w.against} {lastYear}</span>
                        </p>
                    )}
                    <div className="grid gap-2">
                        <h3 className="text-100 leading-100 font-semibold text-muted-foreground">{w.whyQ}</h3>
                        <Diverging
                            rows={[
                                { key: "volume", label: (b.volume ?? 0) < 0 ? w.fewerPacks : w.morePacks, value: b.volume, hint: w.hintVolume },
                                { key: "price", label: (b.price ?? 0) < 0 ? w.lowerPrice : w.higherPrice, value: b.price, hint: w.hintPrice },
                            ]}
                        />
                    </div>
                </>
            )}
            {products && (
                <div className="mt-1 border-t border-border pt-4">
                    <ProductMovers roomy query={contosoPartners.salesMoversQuery(period, filters)} />
                </div>
            )}
        </section>
    );
}

/**
 * One list of the products that moved the most, up or down: each with its name in bold, its variant
 * in grey, the change in full euro in green or red, and under them a thin bar of the change on the
 * scale `max`, which both lists share; the full name and both years on hover. Beside the table, from
 * 1400px wide, the products stand 48px apart, or 64px in a taller panel (`roomy`).
 */
function MoverList({ up, max, rows, roomy }: { up: boolean; max: number; rows: { name: string; mover: ProductMover }[]; roomy?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    const tone = up ? "text-good" : "text-bad";
    return (
        <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3 ${roomy ? "min-[1400px]:grid-rows-[auto_repeat(5,3.25rem)]" : "min-[1400px]:grid-rows-[auto_repeat(5,2.25rem)]"}`}>
            <h3 className="text-200 leading-200 font-semibold text-foreground">
                <span className={tone} aria-hidden="true">{up ? "▲" : "▼"}</span> {up ? w.roseMost : w.fellMost}
            </h3>
            {rows.length === 0 && <p className="text-200 leading-200 text-muted-foreground">–</p>}
            {rows.map(({ name, mover: m }) => {
                const item = splitItemName(name);
                return (
                    <div
                        key={m.description ?? ""}
                        className="grid grid-cols-[minmax(0,1fr)] gap-1.5 self-end"
                        title={`${m.description ?? w.filterBlank}\n${year}: ${formatEuro(m.value ?? 0, culture)}\n${year - 1}: ${formatEuro(m.value_prior ?? 0, culture)}`}
                    >
                        <p className="flex items-baseline justify-between gap-3 text-200 leading-200">
                            <span className="truncate">
                                <span className="font-semibold text-foreground">{item.name}</span>
                                {item.variant && <span className="text-100 text-muted-foreground"> {item.variant}</span>}
                            </span>
                            <span className={`font-numeric font-semibold whitespace-nowrap ${tone}`}>{up ? "+" : ""}{formatEuro(m.change, culture)}</span>
                        </p>
                        <span className="block h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                            <span className={`block h-full rounded-full ${up ? "bg-good" : "bg-bad"}`} style={{ width: `${(Math.abs(m.change ?? 0) / max) * 100}%`, minWidth: 2 }} />
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

/** The products of a query that rose the most and that fell the most, side by side, with bars on one scale; when none moved, the words `empty`, or nothing without them. */
export function ProductMovers({ query, roomy, empty }: { query: string; roomy?: boolean; empty?: string }) {
    const { culture } = useViewer();
    const w = words(culture);
    const movers = useSemanticModelQuery({ connection, query });
    if (movers.data?.status === "error") return <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={movers.data.error.message} /></p>;
    if (!movers.data) return <div className="h-48 animate-pulse rounded-md bg-hover" aria-busy="true" />;
    const list = rowsOf<ProductMover>(movers.data);
    if (list.length === 0) return empty ? <p className="text-200 leading-200 text-muted-foreground">{empty}</p> : null;
    const names = shortItemNames(list.map((m) => m.description ?? w.filterBlank));
    const named = list.map((mover, i) => ({ name: names[i], mover }));
    const max = Math.max(1, ...list.map((m) => Math.abs(m.change ?? 0)));
    return (
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <MoverList up max={max} roomy={roomy} rows={named.filter((r) => (r.mover.change ?? 0) > 0)} />
            <MoverList up={false} max={max} roomy={roomy} rows={named.filter((r) => (r.mover.change ?? 0) < 0).reverse()} />
        </div>
    );
}

/** One of the three figures at the top of To retailers: its name, the figure and a short line under it. */
function TopFigure({ label, value, hint, children }: { label: string; value: string; hint?: string; children: ReactNode }) {
    return (
        <div className="grid min-w-0 content-start gap-0.5 sm:border-l sm:border-border sm:pl-4 sm:first:border-l-0 sm:first:pl-0" title={hint}>
            <span className="text-100 leading-100 text-muted-foreground">{label}</span>
            <span className="font-numeric text-400 leading-400 font-bold whitespace-nowrap text-emphasis-foreground">{value}</span>
            <span className="text-100 leading-100 text-muted-foreground">{children}</span>
        </div>
    );
}

/**
 * To retailers, a quick look at the sales to the retailers, of every distributor, or of the chosen
 * one with the distributors of its supply group, named in the head. At the top three figures: the
 * change in euro and in percent against the same days last year; the number of products sold, with
 * the number of the same days last year; and the distributors' stock today, whatever the period, with
 * the days it lasts, or that the distributor sends no stock. Under them, side by side, the five
 * products that rose the most and the five that fell the most, with bars on one scale. The hover says how the amounts are
 * valued, names a distributor whose data starts this year, since its sales have nothing to compare
 * with, and the day of the last count. The page leaves the panel out for a partner that is no distributor.
 */
function RetailerPanel({ s, loading, error, period, filters }: { s: RetailerSales | undefined; loading: boolean; error: string | null; period: Period; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const stock = useSemanticModelQuery({ connection, query: contosoPartners.stockQuery(filters) });
    const st = rowsOf<PartnerStock>(stock.data)[0];
    const failed = error ?? (stock.data?.status === "error" ? stock.data.error.message : null);

    const picked = filters.partner.length > 0;
    const lastYear = `${new Date().getFullYear() - 1}`;
    const sold = s && (s.value !== null || s.value_prior !== null);
    const change = sold ? (s.value ?? 0) - (s.value_prior ?? 0) : null;
    const started = dayOf(s?.started_date);
    const hint = s?.started && started ? `${w.hintPartnerSellOut}\n${s.started} ${w.dataOnlyFrom} ${formatDate(started, culture, true)}.` : w.hintPartnerSellOut;
    const counted = dayOf(st?.count_date);
    return (
        <section className={PANEL_REST} aria-label={w.colSellOut}>
            <h2 className={`flex min-w-0 items-center gap-2 ${PANEL_HEAD}`} title={hint}>
                <Store className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{w.colSellOut}{picked && s?.members ? ` · ${s.members}` : ""}</span>
            </h2>
            {failed ? (
                <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={failed} /></p>
            ) : loading || !stock.data ? (
                <div className="h-32 animate-pulse rounded-md bg-hover" aria-busy="true" />
            ) : (
                <>
                    <div className="grid gap-4 sm:grid-cols-3">
                        <TopFigure
                            label={`${w.kpiSales} ${w.against} ${lastYear}`}
                            value={`${(change ?? 0) > 0 ? "+" : ""}${formatEuro(change, culture, true)}`}
                            hint={`${hint}\n${formatEuro(s?.value ?? null, culture)} ${w.against} ${formatEuro(s?.value_prior ?? null, culture)}`}
                        >
                            {s && s.value_index !== null && s.value_prior ? (
                                <span className={`font-numeric font-semibold ${s.value_index > 0 ? "text-good" : s.value_index < 0 ? "text-bad" : ""}`}>{formatChange(s.value_index, culture)}</span>
                            ) : null}
                        </TopFigure>
                        <TopFigure label={w.productsSold} value={formatWhole(s?.products ?? 0, culture)}>
                            <span className="font-numeric">{formatWhole(s?.products_prior ?? 0, culture)}</span> {w.inYear} {lastYear}
                        </TopFigure>
                        <TopFigure
                            label={w.stockNow}
                            value={counted ? formatEuro(st?.value ?? null, culture) : "–"}
                            hint={counted ? `${w.hintStock}\n${w.stockLastCount}: ${formatDate(counted, culture, true)}` : undefined}
                        >
                            {!counted ? w.stockNoCount : st && st.cover_days !== null ? <span className="font-numeric" title={w.hintStockDays}>{formatWhole(st.cover_days, culture)} {w.days}</span> : null}
                        </TopFigure>
                    </div>
                    <div className="mt-2">
                        <ProductMovers query={contosoPartners.retailerMoversQuery(period, filters)} />
                    </div>
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The table of the partners

type SortKey = "sales" | "sales_plan" | "sales_prior";

interface Sort {
    key: SortKey;
    descending: boolean;
}

/** The rows by a column, highest or lowest first; a row without the value goes last, equal rows by the sales. */
function sortRows(rows: PartnerRow[], sort: Sort): PartnerRow[] {
    return [...rows].sort((a, b) => {
        const x = a[sort.key];
        const y = b[sort.key];
        const bySales = (b.sales ?? 0) - (a.sales ?? 0);
        if (x === null || y === null) return x === y ? bySales : x === null ? 1 : -1;
        return (sort.descending ? y - x : x - y) || bySales;
    });
}

/** The columns of the table: the partner, the sales, the plan to date and the same days last year. */
const PARTNER_TABLE_GRID = "grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_7.5rem]";

/** The balance of a row by the age of its open invoices, as one thin bar, the oldest the darkest. */
function AgeBar({ ages, className }: { ages: (number | null)[]; className?: string }) {
    const parts = ages.map((a) => Math.max(0, a ?? 0));
    const sum = parts.reduce((s, a) => s + a, 0);
    if (sum <= 0) return null;
    const tones = ["bg-good/60", "bg-plan/70", "bg-bad/50", "bg-bad"];
    return (
        <span className={`flex overflow-hidden rounded-full bg-accent ${className ?? "h-1.5"}`} aria-hidden="true">
            {parts.map((a, i) => (a > 0 ? <span key={i} className={`h-full ${tones[i]}`} style={{ width: `${(a / sum) * 100}%` }} /> : null))}
        </span>
    );
}

/** The labels of the age bands, the youngest first. */
const AGE_BANDS = ["0–30", "31–60", "61–90", "> 90"] as const;

/**
 * Every customer that bought, sold to a retailer or owes, the largest sales first, as the list of
 * Items: the name with the type and the city over the bars of Items (`Bars` of `parts.tsx`),
 * the plan to date the widest at the back, the same days last year in front of it and the sales
 * on top, every row on one scale, with the name and the three amounts on hover; then the sales of
 * this year in bold, the plan to date with the change against it and the same days
 * last year with the change against them; every amount in full, each head with the dot of its series. On a phone the
 * name, this year and the plan stay. A tap on the head of a column orders by it, a second tap the other way round. A tap on a
 * row chooses the partner for every other part of the page, its bars in blue and a chip in the
 * head; a second tap, or the cross of the chip, every partner again.
 */
function PartnerTable({ rows, chosen, onChoose }: { rows: PartnerRow[]; chosen: string | null; onChoose: (partner: string | null) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [sort, setSort] = useState<Sort>({ key: "sales", descending: true });
    const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);
    const max = Math.max(1, ...rows.flatMap((r) => [r.sales ?? 0, r.sales_prior ?? 0, r.sales_plan ?? 0]));
    const year = new Date().getFullYear();
    const lastYear = `${year - 1}`;
    const euro = (v: number | null) => formatEuro(v, culture);

    const head = (key: SortKey, series: Series, label: string, hint: string, wide?: boolean) => {
        const active = sort.key === key;
        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
        return (
            <button
                type="button"
                onClick={() => setSort(active ? { key, descending: !sort.descending } : { key, descending: true })}
                title={hint}
                aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
                className={`pointer-coarse:min-h-11 ${wide ? "hidden sm:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
            >
                <Dot series={series} />{label}
                <Arrow className={`size-3 shrink-0 ${active ? "" : "invisible"}`} aria-hidden="true" />
            </button>
        );
    };
    const amount = (text: string, hint: string, strong?: boolean) => (
        <span className={`whitespace-nowrap font-numeric text-200 leading-200 ${strong ? "font-semibold text-emphasis-foreground" : "text-foreground"}`} title={hint}>{text}</span>
    );

    return (
        <section className="flex min-h-0 flex-col rounded-card border border-border bg-card p-5" aria-label={w.partnersOf}>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">
                    {w.partnersOf} <span className="font-numeric text-200 leading-200 font-normal text-muted-foreground">{formatWhole(sorted.length, culture)} {w.partnersCount}</span>
                </h2>
                {chosen && (
                    <span className="inline-flex max-w-72 items-center gap-1.5 rounded-full bg-signal/10 py-0.5 pr-1 pl-2.5 text-100 leading-100 font-semibold text-signal">
                        <span className="truncate">{w.filterPartner}: {chosen}</span>
                        <button type="button" onClick={() => onChoose(null)} aria-label={w.clearFilters} title={w.clearFilters} className="pointer-coarse:size-11 grid size-5 place-items-center rounded-full outline-none hover:bg-signal/15 focus-visible:ring-2 focus-visible:ring-ring">
                            <X className="size-3" aria-hidden="true" />
                        </button>
                    </span>
                )}
            </div>
            <div className={`${PARTNER_TABLE_GRID} mt-3 border-b border-strong-border px-1 pb-1.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                <span className="tracking-[0.06em] uppercase">{w.filterPartner}</span>
                {head("sales", "this", String(year), w.hintPartnerSales)}
                {head("sales_plan", "plan", w.plan, w.hintPartnerPlan)}
                {head("sales_prior", "last", lastYear, w.sameDaysHint, true)}
            </div>
            <ul className="min-h-0 overflow-y-auto overscroll-contain min-[1400px]:flex-1">
                {sorted.map((r) => {
                    const name = r.name ?? w.filterBlank;
                    const isChosen = chosen !== null && chosen === r.name;
                    const place = [r.customer_type, r.city].filter(Boolean).join(" · ");
                    const hover = [name, `${year}: ${euro(r.sales)}`, `${w.plan}: ${euro(r.sales_plan)}`, `${lastYear}: ${euro(r.sales_prior)}`].join("\n");
                    return (
                        <li key={`${name}|${r.customer_type ?? ""}|${r.city ?? ""}`} className="border-b border-border">
                            <button
                                type="button"
                                aria-pressed={isChosen}
                                disabled={r.name === null}
                                onClick={() => onChoose(isChosen ? null : r.name)}
                                className={`pointer-coarse:min-h-11 ${PARTNER_TABLE_GRID} w-full rounded-lg px-1 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isChosen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-hover"}`}
                            >
                                <span className="grid min-w-0 gap-y-1" title={hover}>
                                    <span className="flex min-w-0 items-baseline gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-0">
                                        <span className={`max-sm:max-w-full truncate text-200 leading-200 ${isChosen ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"}`}>{name}</span>
                                        {place && <span className="max-sm:max-w-full shrink-0 truncate text-100 leading-100 text-muted-foreground">{place}</span>}
                                    </span>
                                    <Bars f={{ sales: r.sales, prior: r.sales_prior, plan: r.sales_plan }} max={max} withPlan open={isChosen} />
                                </span>
                                <span className="text-right">{amount(euro(r.sales), w.hintPartnerSales, true)}</span>
                                <span className="flex flex-col items-end">
                                    {amount(euro(r.sales_plan), w.hintPartnerPlan)}
                                    <Tag value={r.sales_plan_index} base={r.sales_plan} label={w.planToDate} />
                                </span>
                                <span className="hidden flex-col items-end sm:flex">
                                    {amount(euro(r.sales_prior), w.sameDaysHint)}
                                    <Tag value={r.sales_index} base={r.sales_prior} label={w.sameDaysHint} />
                                </span>
                            </button>
                        </li>
                    );
                })}
                {sorted.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
            </ul>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Contoso → Partners: every customer that bought from Contoso, mixing the sales, the payments and
 * a snapshot of the distributors' sales to the retailers (`queries/contoso/partners.ts`). The
 * period bar and the filters of Contoso apply. From 1400px wide in two rows, each in three shares
 * of the width to two: Sales beside Payments and balance, of one height, then the table of the
 * partners beside why the sales moved with the panel To retailers under it, or, for a partner that is no distributor, why the sales moved alone with its products; below 1400px one under the other. A tap on Payment or on Balance owed opens
 * its side panel. A tap on a row of the table chooses the partner: every other part of the page reads
 * the partner alone, through the partner filter of the page (`filters.ts`), and the table keeps every
 * partner. A new period or new filters clear the choice.
 */
export function ContosoPartnersPage() {
    const { period, filters, setPeriod } = useContoso();
    const [held, setHeld] = useState<{ partner: string | null; filters: Filters; period: Period }>({ partner: null, filters, period });
    const chosen = held.filters === filters && held.period === period ? held.partner : null;
    const choose = (partner: string | null) => setHeld({ partner, filters, period });
    // Every part but the table reads the chosen partner alone
    const scoped = useMemo<Filters>(() => (chosen === null ? filters : { ...filters, partner: [chosen] }), [filters, chosen]);
    const [money, setMoney] = useState<MoneyPanelKey | null>(null);

    const kpis = useSemanticModelQuery({ connection, query: contosoPartners.kpisQuery(period, scoped) });
    const table = useSemanticModelQuery({ connection, query: contosoPartners.tableQuery(period, filters) });
    const weeksResult = useSemanticModelQuery({ connection, query: contosoSalesWeeks.query(scoped) });
    const sellOutResult = useSemanticModelQuery({ connection, query: contosoPartners.weeksSellOutQuery(scoped) });
    const sellOutWeeks = sellOutResult.data && sellOutResult.data.status !== "error" ? rowsOf<PartnerSellOutWeek>(sellOutResult.data) : null;
    const weeks = weeksResult.data && weeksResult.data.status !== "error" ? rowsOf<contosoSalesWeeks.SalesWeek>(weeksResult.data) : null;
    const retailer = useSemanticModelQuery({ connection, query: contosoPartners.retailerQuery(period, scoped) });
    const retailerSales = rowsOf<RetailerSales>(retailer.data)[0];
    // A partner chosen that is in no supply group sells nothing to the retailers
    const noDistributor = scoped.partner.length > 0 && retailerSales !== undefined && !retailerSales.members;
    const k = rowsOf<PartnerKpis>(kpis.data)[0];
    const rows = rowsOf<PartnerRow>(table.data);

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <PeriodBar period={period} onChange={setPeriod} />

            {kpis.data?.status === "error" && <QueryError message={kpis.data.error.message} />}
            {weeksResult.data?.status === "error" && <QueryError message={weeksResult.data.error.message} />}
            {sellOutResult.data?.status === "error" && <QueryError message={sellOutResult.data.error.message} />}

            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                {k ? <SalesPanel k={k} weeks={weeks} sellOutWeeks={sellOutWeeks} period={period} /> : kpis.data?.status === "error" ? null : <Skeleton className="h-64" />}
                {k ? <MoneyTable k={k} onOpen={setMoney} /> : kpis.data?.status === "error" ? null : <Skeleton className="h-64" />}
            </div>

            <div className="grid items-start gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="flex min-w-0 flex-col gap-(--grid-gap)">
                    {table.data?.status === "error" ? (
                        <QueryError message={table.data.error.message} />
                    ) : !table.data ? (
                        <Skeleton className="h-80" />
                    ) : (
                        <div className="flex flex-col min-[1400px]:h-[36rem]">
                            <PartnerTable rows={rows} chosen={chosen} onChoose={choose} />
                        </div>
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-(--grid-gap) min-[1400px]:min-h-[36rem]">
                    <WhyPanel k={k} period={period} filters={scoped} products={noDistributor} />
                    {!noDistributor && (
                        <RetailerPanel s={retailerSales} loading={!retailer.data} error={retailer.data?.status === "error" ? retailer.data.error.message : null} period={period} filters={scoped} />
                    )}
                </div>
            </div>

            <PaymentsSidePanel open={money === "payments"} k={k} period={period} filters={scoped} onClose={() => setMoney(null)} />
            <DebtSidePanel open={money === "debt"} k={k} period={period} onClose={() => setMoney(null)} />
        </div>
    );
}
