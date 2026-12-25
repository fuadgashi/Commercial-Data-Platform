import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ErrorText } from "@/components/error-text";
import { AnimatedNumber } from "@/components/animated-number";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, FileText, History, Info, Package, Rows3, Search, Target, TrendingUp, X } from "lucide-react";

import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatDate, formatEuro, formatMonth, formatShare, formatWhole, planShare, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import type { Figure } from "@/queries/contoso/figure-detail";
import { cn } from "@/lib/utils";
import { connection, contosoFilters, contosoItemPartners, contosoItemRetailers, contosoItemsKpis, contosoItemsTable, contosoPeriod, contosoSalesWeeks } from "@/queries";

import { Bars, Dot, QueryError, Skeleton, Tag, type Crumb, type Series } from "./parts";
import { FigurePanel } from "./figure-panel";
import { ItemPanel } from "./item-panel";
import { PeriodBar } from "./period-picker";
import { RETAILERS_HASH, RetailersView, Switch } from "./retailers";
import { SalesWeekChart } from "./sales-week-chart";
import { weekRowsOf, type Measure } from "./week-rows";

type Period = contosoPeriod.Period;
type Filters = contosoFilters.Filters;
type Kpis = contosoItemsKpis.ItemsKpis;
type Values = contosoItemsTable.ItemValues;

// ---------------------------------------------------------------------------------------------
// The figures of the period

/** A change as quiet text, green above and red below, right-aligned so the changes line up. */
function Change({ value, base, title }: { value: number | null; base: number | null; title: string }) {
    const { culture } = useViewer();
    if (value === null || !base) return <span />;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-good" : "text-bad";
    return (
        <span className={`whitespace-nowrap font-numeric text-100 leading-100 font-semibold ${tone}`} title={title}>
            {formatChange(value, culture)}
        </span>
    );
}

/** The change against the same days last year as a small pill, green or red. */
function ChangePill({ value, base, title }: { value: number | null; base: number | null; title: string }) {
    const { culture } = useViewer();
    if (value === null || !base) return <span />;
    const tone = value === 0 ? "bg-muted text-muted-foreground" : value > 0 ? "bg-good/10 text-good" : "bg-bad/10 text-bad";
    return (
        <span className={`justify-self-end whitespace-nowrap rounded-full px-2 py-0.5 font-numeric text-100 leading-100 font-semibold md:justify-self-center ${tone}`} title={title}>
            {formatChange(value, culture)}
        </span>
    );
}

/**
 * The figures of the period in one card, so the list starts high on the page. On the left, the
 * wider part, the sales in full with the plan to date and the same days last year beside them as
 * one aligned list, each with its change (for this month with the plan of the whole month and the
 * share of it due by today), and the weeks of this year by month as a chart. On the right the
 * presence of the products, the invoices issued and the products per invoice as one small table:
 * the value, the same days last year and the change, and for one month the best month (for the
 * products per invoice the best month of this year, as the model keeps it) or for the whole year
 * the whole of last year. Every head, name and value says on hover what it holds, and a tap on a
 * row opens its side panel, as on Other figures of Sales. In a narrow card the two halves stack, and on a phone the table keeps the name, the value and the change.
 * The sales part follows the switch Value / Quantity and the choice of the list; the three counts
 * read every item.
 */
function ItemsFigures({ k, period, filters, weeks, measure, chosen }: {
    /** The family or item chosen in the list, named beside the title. */
    chosen: string | null;
    k: Kpis;
    period: Period;
    filters: Filters;
    weeks: contosoSalesWeeks.SalesWeek[] | null;
    measure: Measure;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    // The week under the pointer: the sales, the plan and last year then show that week
    const [active, setActive] = useState<number | null>(null);
    // The figure whose side panel is open, as on Other figures of Sales
    const [open, setOpen] = useState<Figure | null>(null);
    const weekRows = useMemo(() => (weeks ? weekRowsOf(weeks, measure) : null), [weeks, measure]);
    const week = active === null || !weekRows ? null : weekRows[active] ?? null;
    const year = new Date().getFullYear();
    const whole = (v: number | null) => formatWhole(v, culture);
    // The sales part in the measure shown: euro in full, or the quantity
    const full = (v: number | null) => (measure === "value" ? formatEuro(v, culture) : formatWhole(v, culture));
    const m = measure === "value"
        ? { sales: k.sales, plan: k.plan, planIndex: k.plan_index, prior: k.sales_prior, priorIndex: k.sales_index, planMonth: k.plan_month }
        : { sales: k.packs, plan: k.packs_plan, planIndex: k.packs_plan_index, prior: k.packs_prior, priorIndex: k.packs_index, planMonth: k.packs_plan_month };
    const ratio = (v: number | null) => (v === null ? "–" : v.toLocaleString(culture, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    const isMonth = contosoPeriod.isThisMonth(period);
    const oneMonth = contosoPeriod.isOneMonth(period);
    const wholeYear = !oneMonth && contosoPeriod.isYear(period);
    const dates = `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;
    const extraHead = oneMonth ? k.best_label ?? "" : wholeYear ? `${year - 1} (${w.wholeYear})` : null;
    const extraTitle = oneMonth ? `${k.best_label ?? ""} ${w.lastTwelveMonths}` : `${year - 1} (${w.wholeYear})`;
    // The figures shown: the week under the pointer, or the period
    const shown = week
        ? { sales: week.sales, plan: week.plan, planIndex: week.plan_index, prior: week.prior, priorIndex: week.sales_index }
        : m;
    const weekRange = week?.from && week.to
        ? week.from.getTime() === week.to.getTime() ? formatDate(week.from, culture) : `${formatDate(week.from, culture)} – ${formatDate(week.to, culture)}`
        : "";
    const label = week ? `${formatMonth(new Date(period.from.getFullYear(), week.month - 1, 1), culture)} · ${w.weekOfMonth} ${week.week_month} · ${weekRange}${week.current ? ` · ${w.weekSoFar}` : ""}` : dates;
    const rows = [
        {
            key: "products" as Figure, icon: Package, title: w.kpiPresence, hint: w.descProducts, value: whole(k.products), prior: whole(k.products_prior),
            change: k.products_index, base: k.products_prior, extra: oneMonth ? whole(k.products_best) : whole(k.products_last_year), extraNote: null,
        },
        {
            key: "invoices" as Figure, icon: FileText, title: w.kpiInvoices, hint: w.descInvoices, value: whole(k.invoices), prior: whole(k.invoices_prior),
            change: k.invoices_index, base: k.invoices_prior, extra: oneMonth ? whole(k.invoices_best) : whole(k.invoices_last_year), extraNote: null,
        },
        {
            key: "per_invoice" as Figure, icon: Rows3, title: w.kpiPerInvoice, hint: w.descPerInvoice, value: ratio(k.per_invoice), prior: ratio(k.per_invoice_prior),
            change: k.per_invoice_index, base: k.per_invoice_prior,
            // The model keeps the best month of products per invoice for this year
            extra: oneMonth ? ratio(k.per_invoice_best) : ratio(k.per_invoice_last_year), extraNote: oneMonth ? w.thisYearSoFar : null,
        },
    ];
    // Plain class strings: cn (tailwind-merge) reads the app's sizes text-100 and text-200 as colours.
    // Every column of numbers has one width; this year stands before last year
    const grid = extraHead
        ? "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 @min-[26rem]:grid-cols-[minmax(0,1fr)_repeat(4,4.25rem)] @min-[26rem]:gap-x-2.5"
        : "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 @min-[26rem]:grid-cols-[minmax(0,1fr)_repeat(3,4.25rem)] @min-[26rem]:gap-x-2.5";
    const head = "cursor-help text-100 leading-100 font-semibold text-muted-foreground";
    // Sales takes the wider part of the card; the three counts a narrow column on the right

    return (
        <div className="@container">
            <section className="grid gap-6 rounded-card border border-border bg-card p-5 @min-[65rem]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] @min-[65rem]:gap-8" aria-label={w.kpiSales}>
                <div className="flex min-w-0 flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="flex min-w-0 items-center gap-2.5 text-300 leading-300 font-bold text-emphasis-foreground">
                            <span className="grid size-9 place-items-center rounded-xl bg-muted text-brand-foreground"><TrendingUp className="size-4.5" aria-hidden="true" /></span>
                            <span className="min-w-0">
                                {w.kpiSales}
                                {chosen && <span className="block truncate text-200 leading-200 font-semibold text-muted-foreground" title={chosen}>{chosen}</span>}
                            </span>
                        </h2>
                        {/* What the figures show: the period, or the week under the pointer */}
                        <span className={`truncate rounded-full px-2.5 py-1 text-100 leading-100 font-semibold ${week ? "bg-signal/10 text-signal" : "bg-muted text-muted-foreground"}`} aria-live="polite">
                            {label}
                        </span>
                    </div>

                    {/* The sales, and beside them the plan to date and the same days last year as one aligned list:
                        the name, the amount in full and the change against it, for the period or the week under the pointer */}
                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
                        <div aria-live="polite">
                            <AnimatedNumber
                                value={shown.sales}
                                format={full}
                                className="font-numeric text-hero-900 leading-hero-900 font-bold tracking-tight text-emphasis-foreground"
                            />
                        </div>
                        <dl className="grid grid-cols-[minmax(0,1fr)_auto_4rem] items-center gap-x-4 gap-y-2.5 text-200 leading-200" aria-live="polite">
                            <dt className="flex min-w-0 items-center gap-2 text-muted-foreground" title={measure === "value" ? w.hintPlan : w.hintPlanPacks}>
                                <Target className="size-3.5 shrink-0 text-plan" aria-hidden="true" /><span className="truncate">{w.planToDate}</span>
                            </dt>
                            <dd className="whitespace-nowrap text-right font-numeric font-semibold text-foreground">{full(shown.plan)}</dd>
                            <dd className="text-right"><Change value={shown.planIndex} base={shown.plan} title={w.againstPlanToDate} /></dd>

                            <dt className="flex min-w-0 items-center gap-2 text-muted-foreground" title={measure === "value" ? w.sameDaysHint : w.sameDaysPacksHint}>
                                <History className="size-3.5 shrink-0 text-last-year" aria-hidden="true" /><span className="truncate">{k.same_days_label}</span>
                            </dt>
                            <dd className="whitespace-nowrap text-right font-numeric font-semibold text-foreground">{full(shown.prior)}</dd>
                            <dd className="text-right"><Change value={shown.priorIndex} base={shown.prior} title={measure === "value" ? w.sameDaysHint : w.sameDaysPacksHint} /></dd>

                            {!week && isMonth && (
                                <dd className="col-span-3 text-100 leading-100 text-muted-foreground">
                                    {w.planWholeMonth} {full(m.planMonth)} · {formatShare(planShare(m.plan, m.planMonth), culture)} {w.byToday}
                                </dd>
                            )}
                        </dl>
                    </div>

                    <SalesWeekChart rows={weekRows} period={period} active={active} onActive={setActive} />
                </div>

                <div className="flex min-w-0 flex-col @min-[65rem]:border-l @min-[65rem]:border-border @min-[65rem]:pl-8">
                    <div className="@container flex flex-1 flex-col">
                        {/* The heads stand on the foot line of the head row; a head wider than its column wraps */}
                        <div className={`${grid} hidden items-end border-b border-strong-border pb-1.5 @min-[26rem]:grid`}>
                            <span />
                            {/* The years name their columns, with the dot of their colour, as in Day by day */}
                            <span className={`${head} inline-flex items-center justify-end gap-1 @min-[26rem]:justify-center`} title={`${w.valueHint}: ${dates}`}><Dot series="this" />{year}</span>
                            <span className={`${head} inline-flex items-center justify-end gap-1 @min-[26rem]:justify-center`} title={`${k.same_days_label ?? ""}: ${w.sameDaysHint}`}><Dot series="last" />{year - 1}</span>
                            <span className={`${head} text-center`} title={w.changeHint}>{w.change}</span>
                            {extraHead && <span className={`${head} text-right @min-[26rem]:text-center`} title={extraTitle}>{extraHead}</span>}
                        </div>
                        <ul className="flex flex-1 flex-col">
                            {rows.map((r) => (
                                <li key={r.key} className="flex flex-1 border-b border-border last:border-b-0">
                                    {/* A tap on the row opens its side panel */}
                                    <button
                                        type="button"
                                        onClick={() => setOpen(r.key)}
                                        aria-haspopup="dialog"
                                        title={w.figureOpen}
                                        className={`pointer-coarse:min-h-11 ${grid} w-full items-center rounded-lg py-2.5 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                                    >
                                    <span className="flex min-w-0 items-center gap-2.5" title={`${r.title}: ${r.hint}`}>
                                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-brand-foreground"><r.icon className="size-3.5" aria-hidden="true" /></span>
                                        <span className="text-200 leading-200 font-semibold text-foreground">{r.title}</span>
                                    </span>
                                    <span className="whitespace-nowrap text-right font-numeric text-300 leading-300 font-semibold text-emphasis-foreground @min-[26rem]:text-center" title={`${r.title} · ${dates}`}>{r.value}</span>
                                    <span className="hidden whitespace-nowrap text-right font-numeric text-200 leading-200 text-foreground @min-[26rem]:block @min-[26rem]:text-center" title={`${r.title} · ${k.same_days_label ?? ""}`}>{r.prior}</span>
                                    <ChangePill value={r.change} base={r.base} title={`${r.title} · ${w.changeHint}`} />
                                    {extraHead && (
                                        <span className="hidden text-right @min-[26rem]:block @min-[26rem]:text-center" title={`${r.title} · ${extraTitle}`}>
                                            <span className="block whitespace-nowrap font-numeric text-200 leading-200 text-foreground">{r.extra}</span>
                                            {r.extraNote && <span className="block truncate text-100 leading-100 text-muted-foreground">{r.extraNote}</span>}
                                        </span>
                                    )}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                <FigurePanel
                    row={rows.find((r) => r.key === open) ?? null}
                    period={period}
                    filters={filters}
                    sameDaysLabel={k.same_days_label}
                    onClose={() => setOpen(null)}
                />
            </section>
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// The families, their items and the partners of an item

/** A product family with its subtotal and its items, the largest first. */
interface Family {
    name: string;
    values: Values;
    items: { name: string; values: Values }[];
}

/** Largest sales first; rows without sales after, by their plan. */
function bySales(a: { values: Values }, b: { values: Values }) {
    return (b.values.sales ?? -Infinity) - (a.values.sales ?? -Infinity) || (b.values.plan_year ?? 0) - (a.values.plan_year ?? 0);
}

/** The rows of the query as families with their items, and the total. */
function toFamilies(rows: contosoItemsTable.ItemRow[], blank: string): { families: Family[]; total: Values | null } {
    const byName = new Map<string, Family>();
    let total: Values | null = null;
    for (const row of rows) {
        if (row.is_family) {
            total = row;
            continue;
        }
        const name = row.product_family || blank;
        if (!byName.has(name)) byName.set(name, { name, values: row, items: [] });
        const family = byName.get(name) as Family;
        if (row.is_item) family.values = row;
        else family.items.push({ name: row.description || blank, values: row });
    }
    const families = [...byName.values()].sort(bySales);
    for (const s of families) s.items.sort(bySales);
    return { families, total };
}

/**
 * Name and bars, then this year, the plan to date and the same days last year; on a phone the name
 * on its own line, then the bars, this year and the plan. The last column holds the touch area of the details. Plain class strings: `cn` (tailwind-merge) reads the app's
 * sizes `text-100` and `text-200` as colours and drops them.
 */
const ITEM_GRID = "grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_1rem] items-center gap-x-2 gap-y-1 sm:gap-x-3 sm:grid-cols-[minmax(10rem,2.5fr)_minmax(6.25rem,1fr)_minmax(6.25rem,1fr)_minmax(6.25rem,1fr)_1rem] sm:pointer-coarse:grid-cols-[minmax(8rem,2.5fr)_minmax(6.25rem,1fr)_minmax(6.25rem,1fr)_minmax(6.25rem,1fr)_2.75rem]";

/** The columns the list sorts by. */
type SortKey = "sales" | "prior" | "plan";

/** What the list shows: the sales in value or the quantity sold. */

/**
 * The values of a row in the measure shown: in quantity the sales, the same days last year and the
 * plan to date, with their changes, take the places of the values, so the columns, the bars and the
 * order read either.
 */
function inMeasure(v: Values, measure: Measure): Values {
    return measure === "value" ? v : {
        ...v,
        sales: v.packs, prior: v.packs_prior, plan: v.packs_plan,
        prior_index: v.packs_prior_index, plan_index: v.packs_plan_index,
    };
}

interface Column {
    key: SortKey;
    header: ReactNode;
    /** The name of the column in words, for a screen reader. */
    label: string;
    /** What the column holds, on hover of its head and its values, as in Day by day. */
    hint: string;
    /** The value the list sorts by; none when the column has nothing to sort. */
    sort?: (v: Values) => number | null;
    wide: boolean;
    strong?: boolean;
    value: (v: Values) => string;
    tag?: (v: Values) => ReactNode;
}

function columnsOf(k: Kpis, culture: string, measure: Measure): Column[] {
    const w = words(culture);
    const year = new Date().getFullYear();
    // Every amount in full: euro, or the quantity
    const full = (v: number | null) => (measure === "value" ? formatEuro(v, culture) : formatWhole(v, culture));
    const value = measure === "value";
    const head = (series: Series, text: ReactNode) => <span className="inline-flex items-center gap-1"><Dot series={series} />{text}</span>;
    // This year, then the plan, then last year; only this year stands out, as in Day by day
    return [
        {
            key: "sales", header: head("this", year), label: String(year), hint: value ? w.hintSales : w.hintPacks, sort: (v) => v.sales,
            wide: false, strong: true, value: (v) => full(v.sales),
        },
        {
            key: "plan", header: head("plan", w.plan), label: w.plan, hint: value ? w.hintPlan : w.hintPlanPacks, sort: (v) => v.plan, wide: false,
            value: (v) => full(v.plan),
            tag: (v) => <Tag value={v.plan_index} base={v.plan} label={k.plan_label ?? ""} />,
        },
        {
            key: "prior", header: head("last", year - 1), label: String(year - 1),
            hint: `${k.same_days_label ?? ""}: ${value ? w.sameDaysHint : w.sameDaysPacksHint}`, sort: (v) => v.prior,
            wide: true, value: (v) => full(v.prior),
            tag: (v) => <Tag value={v.prior_index} base={v.prior} label={k.same_days_label ?? ""} />,
        },
    ];
}

function maxOf(rows: Values[]): number {
    return Math.max(1, ...rows.flatMap((v) => [v.sales ?? 0, v.prior ?? 0, v.plan ?? 0]));
}

/** The values of a row in their columns. */
function Cells({ v, columns, tone }: { v: Values; columns: Column[]; tone: "family" | "item" | "total" }) {
    const size = "text-200 leading-200";
    return (
        <>
            {columns.map((c, j) => {
                const bold = tone === "total" || c.strong;
                const color = bold ? "text-emphasis-foreground" : "text-foreground";
                const value = <span className={`whitespace-nowrap font-numeric ${size} ${bold ? "font-semibold" : ""} ${color}`} title={c.hint}>{c.value(v)}</span>;
                return c.tag ? (
                    <span key={j} className={`${c.wide ? "hidden sm:flex" : "flex"} flex-col items-end`}>{value}{c.tag(v)}</span>
                ) : (
                    <span key={j} className={`${c.wide ? "hidden sm:block" : ""} text-right`}>{value}</span>
                );
            })}
        </>
    );
}

/** The name over the bars, with every full amount on hover. */
function NameAndBars({ name, sub, v, max, open, tone, measure }: {
    name: string;
    sub?: string;
    v: Values;
    max: number;
    open?: boolean;
    tone: "family" | "item";
    measure: Measure;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    const amount = (x: number | null) => (measure === "value" ? formatEuro(x, culture) : formatWhole(x, culture));
    const hover = [
        name,
        `${year}: ${amount(v.sales)}`,
        `${w.plan}: ${amount(v.plan)}`,
        `${year - 1}: ${amount(v.prior)}`,
    ].join("\n");
    const text = tone === "family" ? `text-200 leading-200 ${open ? "font-bold" : "font-semibold"}` : `text-200 leading-200 ${open ? "font-semibold" : ""}`;
    return (
        <span className="grid min-w-0 gap-y-1 max-sm:contents" title={hover}>
            <span className={`flex min-w-0 items-baseline gap-2 max-sm:col-span-full ${tone === "item" ? "max-sm:pr-11" : ""}`}>
                <span className={`truncate ${open ? "text-emphasis-foreground" : "text-foreground"} ${text}`}>{name}</span>
                {sub && <span className="shrink-0 text-100 leading-100 text-muted-foreground">{sub}</span>}
            </span>
            <Bars f={v} max={max} withPlan open={open} />
        </span>
    );
}

/** The column the list sorts by, and whether the highest comes first. */
interface Sort {
    key: SortKey;
    descending: boolean;
}

/** The rows by the value of a column, highest or lowest first; a row without the value goes last, and equal rows by sales. */
function sortRows<T extends { values: Values }>(rows: T[], value: (v: Values) => number | null, descending: boolean): T[] {
    return [...rows].sort((a, b) => {
        const x = value(a.values);
        const y = value(b.values);
        if (x === null || y === null) return x === y ? bySales(a, b) : x === null ? 1 : -1;
        return (descending ? y - x : x - y) || bySales(a, b);
    });
}

/** The rows of the side panel: the partner with its type and city over its bars, then this year and the plan. */
const PARTNER_GRID = "grid grid-cols-[minmax(0,1fr)_5.75rem_5.25rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";

/**
 * The choice of the side panel in a box: whether a family or an item, its name, for an item a
 * way back to its family, and a cross back to every item. Each name stays on one line, in full on hover.
 */
function ChoiceHead({ selection, crumbs }: { selection: NonNullable<contosoItemPartners.Selection>; crumbs: Crumb[] }) {
    const { culture } = useViewer();
    const w = words(culture);
    const all = crumbs[0];
    const parent = selection.kind === "item" && crumbs.length > 2 ? crumbs[crumbs.length - 2] : null;
    const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring";
    return (
        <div className="mt-2 flex min-w-0 items-start gap-2 rounded-md bg-hover px-3 py-2">
            <div className="grid min-w-0 flex-1 gap-y-0.5">
                <span className="text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    {selection.kind === "item" ? w.filterItem : w.filterFamily}
                </span>
                <span className="truncate text-200 leading-200 font-semibold text-emphasis-foreground" title={selection.name}>{selection.name}</span>
                {parent?.onClick && (
                    <button type="button" onClick={parent.onClick} title={parent.label} className={`pointer-coarse:min-h-11 flex min-w-0 items-center gap-1 rounded text-left text-100 leading-100 text-muted-foreground hover:text-foreground hover:underline ${focus}`}>
                        <ArrowLeft className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{parent.label}</span>
                    </button>
                )}
            </div>
            {all?.onClick && (
                <button type="button" onClick={all.onClick} title={w.allItems} aria-label={w.allItems} className={`pointer-coarse:size-11 pointer-coarse:grid pointer-coarse:place-items-center shrink-0 rounded p-0.5 text-muted-foreground hover:bg-card hover:text-foreground ${focus}`}>
                    <X className="size-4" aria-hidden="true" />
                </button>
            )}
        </div>
    );
}

/**
 * The partners of the chosen family or item, or of every item when none is chosen, the largest
 * first. The head shows its sales and number of partners, and the choice in a box (`ChoiceHead`). Each partner shows its name, with the customer type and the city under it, over the
 * nested bars of this year, the same days last year and the plan; then this year with the change
 * against last year, and the plan to date with the change against it. The partners that bought in
 * the same days last year but not in the period follow apart, in grey, with what they bought last year.
 */
function PartnerPanel({ period, selection, crumbs, selected, filters, measure }: {
    measure: Measure;
    period: Period;
    selection: contosoItemPartners.Selection;
    crumbs: Crumb[];
    /** The values of the chosen family or item, or the total. */
    selected: Values | null;
    filters: Filters;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoItemPartners.query(period, selection, filters) });
    // In quantity the packs take the places of the values, the largest first; the share stays of the sales
    const rows = rowsOf<contosoItemPartners.ItemPartner>(result.data).map((p) => (measure === "value" ? p : {
        ...p, sales: p.sales === null ? null : p.packs, prior: p.packs_prior, plan: p.packs_plan,
        prior_index: p.packs_prior_index, plan_index: p.packs_plan_index,
    }));
    const buying = measure === "value" ? rows.filter((p) => p.sales !== null) : rows.filter((p) => p.sales !== null).sort((a, b) => (b.sales ?? 0) - (a.sales ?? 0));
    const lost = rows.filter((p) => p.sales === null);
    const max = Math.max(1, ...buying.flatMap((p) => [p.sales ?? 0, p.prior ?? 0, p.plan ?? 0]));
    const year = new Date().getFullYear();
    // Every amount in full: euro, or the quantity
    const full = (v: number | null) => (measure === "value" ? formatEuro(v, culture) : formatWhole(v, culture));
    const place = (p: contosoItemPartners.ItemPartner) => [p.customer_type || w.filterBlank, p.city || w.filterBlank].join(" · ");

    return (
        <section className="flex min-h-0 flex-1 flex-col rounded-card border border-border bg-card p-5" aria-label={w.partnersOf}>
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 items-baseline gap-x-3">
                    <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">{w.partnersOf}</h2>
                    {!selection && <span className="truncate text-200 leading-200 text-muted-foreground">{w.allItems}</span>}
                </div>
                {selected && (
                    <p className="font-numeric text-200 leading-200 text-muted-foreground">
                        <span className="font-semibold text-foreground">{full(selected.sales)}</span>
                        {result.data && ` · ${formatWhole(buying.length, culture)} ${w.partnersCount}`}
                    </p>
                )}
            </div>
            {selection && <ChoiceHead selection={selection} crumbs={crumbs} />}

            <div className={`${PARTNER_GRID} mt-3 border-b border-border pb-1.5 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground`}>
                <span>{w.filterPartner}</span>
                <span className="inline-flex items-center justify-end gap-1"><Dot series="this" />{year}</span>
                <span className="inline-flex items-center justify-end gap-1"><Dot series="plan" />{w.plan}</span>
            </div>

            {result.data?.status === "error" ? (
                <p role="alert" className="mt-3 text-200 leading-200 text-foreground"><ErrorText message={result.data.error.message} /></p>
            ) : !result.data ? (
                <div className="mt-3 h-40 animate-pulse rounded-md bg-hover" aria-busy="true" />
            ) : (
                <ul className="max-h-[25rem] min-h-0 overflow-y-auto overscroll-contain min-[1400px]:max-h-none min-[1400px]:flex-1">
                    {buying.map((p, i) => (
                        <li key={`${p.name}-${i}`} className={`${PARTNER_GRID} border-b border-border py-2`}>
                            <span
                                className="grid min-w-0 gap-y-1"
                                title={[p.name ?? "", `${year}: ${full(p.sales)}`, `${w.plan}: ${full(p.plan)}`, `${year - 1}: ${full(p.prior)}`].join("\n")}
                            >
                                <span className="truncate text-200 leading-200 font-medium text-foreground">{p.name ?? "–"}</span>
                                <span className="truncate text-100 leading-100 text-muted-foreground">{place(p)}</span>
                                <Bars f={{ sales: p.sales, prior: p.prior, plan: p.plan }} max={max} withPlan />
                            </span>
                            <span className="flex flex-col items-end">
                                <span className="whitespace-nowrap font-numeric text-200 leading-200 font-semibold text-emphasis-foreground" title={measure === "value" ? w.hintSales : w.hintPacks}>{full(p.sales)}</span>
                                <Tag value={p.prior_index} base={p.prior} label={`${year - 1}: ${full(p.prior)}`} />
                            </span>
                            <span className="flex flex-col items-end">
                                <span className="whitespace-nowrap font-numeric text-200 leading-200 text-foreground" title={measure === "value" ? w.hintPlan : w.hintPlanPacks}>{full(p.plan)}</span>
                                <Tag value={p.plan_index} base={p.plan} label={w.planToDate} />
                            </span>
                        </li>
                    ))}
                    {buying.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{w.noSales}</li>}
                    {lost.length > 0 && (
                        <li className="pt-3 pb-1 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">{w.boughtLastYearOnly}</li>
                    )}
                    {lost.map((p, i) => (
                        <li key={`lost-${p.name}-${i}`} className={`${PARTNER_GRID} border-b border-border py-1.5`}>
                            <span className="grid min-w-0">
                                <span className="truncate text-200 leading-200 text-muted-foreground">{p.name ?? "–"}</span>
                                <span className="truncate text-100 leading-100 text-muted-foreground">{place(p)}</span>
                            </span>
                            <span className="col-span-2 whitespace-nowrap text-right font-numeric text-200 leading-200 text-muted-foreground">
                                {year - 1}: {full(p.prior)}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

/**
 * The product families with the nested bars of this year, the same days last year and the plan,
 * and the amounts beside them. A search box narrows the list to the families and the items whose
 * name holds the words, opened; the order is by sales, the largest first, or by a change, the
 * weakest first. Tapping a family opens its items and shows its partners in the side panel;
 * tapping an item shows the item's partners, and tapping it again the family's. The changes
 * stand as tags: against the plan under the plan and against last year under last year. A switch
 * shows the list in value or in quantity. An item with a plan but without sales this year shows
 * too, so a missed item is in sight.
 */
function FamilyList({ families, total, k, open, selection, onFamily, onItem, onDetails, measure, onMeasure }: {
    /** Opens the side panel of an item (`item-panel.tsx`). */
    onDetails: (item: string) => void;
    measure: Measure;
    onMeasure: (measure: Measure) => void;
    families: Family[];
    total: Values | null;
    k: Kpis;
    open: string | null;
    selection: contosoItemPartners.Selection;
    onFamily: (name: string) => void;
    onItem: (family: string, item: string) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const [search, setSearch] = useState("");
    const [chosenSort, setSort] = useState<Sort>({ key: "sales", descending: true });
    const columns = columnsOf(k, culture, measure);
    const isChosen = (kind: "family" | "item", name: string) => selection?.kind === kind && selection.name === name;
    // A column without a value to sort, such as the plan of a period without a plan, sorts by sales
    const sorted = columns.find((c) => c.key === chosenSort.key && c.sort) ?? columns[0];
    const sort: Sort = sorted.key === chosenSort.key ? chosenSort : { key: sorted.key, descending: true };
    const sortValue = sorted.sort ?? ((v: Values) => v.sales);
    // A tap on a column sorts by it, the highest first; a second tap, the lowest first
    const sortBy = (key: SortKey) => setSort(sort.key === key ? { key, descending: !sort.descending } : { key, descending: true });

    // The search keeps a family whose name holds the words with every item, and any other
    // family with the items whose name holds them; a search opens every family it keeps
    const term = search.trim().toLowerCase();
    const measured = families.map((s) => ({
        ...s,
        values: inMeasure(s.values, measure),
        items: s.items.map((i) => ({ ...i, values: inMeasure(i.values, measure) })),
    }));
    const totalShown = total && inMeasure(total, measure);
    const shown = sortRows(measured, sortValue, sort.descending).flatMap((s) => {
        const items = sortRows(s.items, sortValue, sort.descending);
        if (!term || s.name.toLowerCase().includes(term)) return [{ ...s, items }];
        const matching = items.filter((i) => i.name.toLowerCase().includes(term));
        return matching.length > 0 ? [{ ...s, items: matching }] : [];
    });
    const max = maxOf(shown.map((s) => s.values));

    return (
        <section className="flex min-h-0 flex-col rounded-card border border-border bg-card p-5" aria-label={w.familiesAndItems}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                    <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">{w.familiesAndItems}</h2>
                    <p className="text-100 leading-100 text-muted-foreground">{w.openFamily}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 rounded-full border border-strong-border px-2.5 py-1 focus-within:ring-2 focus-within:ring-ring">
                        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={w.searchItems}
                            aria-label={w.searchItems}
                            className="pointer-coarse:-my-1 pointer-coarse:min-h-11 w-40 bg-transparent text-200 leading-200 text-foreground outline-none placeholder:text-muted-foreground"
                        />
                    </label>
                    <Switch
                        label={w.itemsMeasure}
                        value={measure}
                        onChange={onMeasure}
                        options={[{ id: "value", label: w.viewValues }, { id: "packs", label: w.packs }]}
                    />
                </div>
            </div>

            <div className={`${ITEM_GRID} mt-3 border-b border-border px-1 pb-1.5 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground`}>
                <span className="max-sm:col-span-full">{w.familyColumn}</span>
                {columns.map((c) => {
                    if (!c.sort) return <span key={c.key} className={`${c.wide ? "hidden sm:block" : ""} cursor-help whitespace-nowrap text-right`} title={c.hint}>{c.header}</span>;
                    const active = sort.key === c.key;
                    const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
                    const order = active && sort.descending ? w.lowestFirst : w.highestFirst;
                    return (
                        <button
                            key={c.key}
                            type="button"
                            onClick={() => sortBy(c.key)}
                            title={`${c.hint}\n${w.sortBy} ${c.label}: ${order}`}
                            aria-label={`${w.sortBy} ${c.label}: ${order}`}
                            className={`pointer-coarse:min-h-11 ${c.wide ? "hidden sm:flex" : "flex"} items-center justify-end gap-0.5 whitespace-nowrap rounded uppercase tracking-[0.06em] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-emphasis-foreground" : ""}`}
                        >
                            {c.header}
                            <Arrow className={`size-3 shrink-0 ${active ? "" : "invisible"}`} aria-hidden="true" />
                        </button>
                    );
                })}
                <span />
            </div>

            <ul className="max-h-[25rem] min-h-0 overflow-y-auto overscroll-contain min-[1400px]:max-h-none min-[1400px]:flex-1">
                {shown.map((s) => {
                    const isOpen = s.name === open || term !== "";
                    const itemMax = maxOf(s.items.map((i) => i.values));
                    const chosen = isChosen("family", s.name);
                    return (
                        <li key={s.name} className="border-b border-border">
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-pressed={chosen}
                                onClick={() => onFamily(s.name)}
                                className={`pointer-coarse:min-h-11 ${ITEM_GRID} w-full rounded-lg px-1 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isOpen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-hover"}`}
                            >
                                <NameAndBars name={s.name} sub={`${s.items.length} ${w.items}`} v={s.values} max={max} open={isOpen} tone="family" measure={measure} />
                                <Cells v={s.values} columns={columns} tone="family" />
                                <ChevronRight className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-90")} aria-hidden="true" />
                            </button>
                            {/* The open family stands out as an open day of Day by day: shaded, with a bar of the
                                brand on the left and its name in bold, its items on a light panel under it */}
                            {isOpen && (
                                <ul className="mb-1.5 rounded-lg bg-hover px-1 py-1">
                                    {s.items.map((item) => {
                                        const itemChosen = isChosen("item", item.name);
                                        return (
                                            <li key={item.name} className="relative">
                                                <button
                                                    type="button"
                                                    aria-pressed={itemChosen}
                                                    onClick={() => onItem(s.name, item.name)}
                                                    className={`pointer-coarse:min-h-11 ${ITEM_GRID} w-full rounded-lg py-1.5 pl-3 pr-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${itemChosen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}
                                                >
                                                    <NameAndBars name={item.name} sub={item.values.sales === null ? w.noSales : undefined} v={item.values} max={itemMax} open={itemChosen} tone="item" measure={measure} />
                                                    <Cells v={item.values} columns={columns} tone="item" />
                                                    <span />
                                                </button>
                                                {/* Beside the row, over its last column: a button holds no button */}
                                                <button
                                                    type="button"
                                                    onClick={() => onDetails(item.name)}
                                                    aria-label={`${w.itemDetails}: ${item.name}`}
                                                    title={w.itemDetails}
                                                    className="absolute top-1/2 right-0.5 grid size-5 -translate-y-1/2 pointer-coarse:size-11 max-sm:top-0 max-sm:translate-y-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-card hover:text-brand-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                                >
                                                    <Info className="size-3.5" aria-hidden="true" />
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </li>
                    );
                })}
                {shown.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
            </ul>

            {totalShown && (
                <div className={`${ITEM_GRID} border-t border-border px-1 pt-2.5`}>
                    <span className="text-200 leading-200 font-semibold text-emphasis-foreground">{w.total}</span>
                    <Cells v={totalShown} columns={columns} tone="total" />
                    <span />
                </div>
            )}
        </section>
    );
}

/** The open family and the choice of the side panel and of the retailers, held by the page. */
interface Choice {
    open: string | null;
    selection: contosoItemPartners.Selection;
}

const NO_CHOICE: Choice = { open: null, selection: null };

/** The path to the choice: every item, the family, the item; each step before the last a way back. */
function crumbsOf(choice: Choice, onChoice: (choice: Choice) => void, allItems: string): Crumb[] {
    const { open, selection } = choice;
    const familyName = selection?.kind === "item" ? open : selection?.name ?? null;
    return [
        { label: allItems, onClick: selection ? () => onChoice(NO_CHOICE) : undefined },
        ...(familyName ? [{ label: familyName, onClick: selection?.kind === "item" ? () => onChoice({ open, selection: { kind: "family", name: familyName } }) : undefined }] : []),
        ...(selection?.kind === "item" ? [{ label: selection.name }] : []),
    ];
}

/**
 * The list and the side panel. A family opens on a tap and its partners fill the panel; a tap
 * on an open family closes it and the panel shows every item again. From 1400px wide the panel
 * stands beside the list, both 36rem high, as the list needs about 650px for its columns; below,
 * under it.
 */
function FamiliesAndPartners({ measure, onMeasure, families, total, k, period, filters, choice, onChoice }: {
    families: Family[];
    total: Values | null;
    k: Kpis;
    period: Period;
    filters: Filters;
    choice: Choice;
    onChoice: (choice: Choice) => void;
    measure: Measure;
    onMeasure: (measure: Measure) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const { open, selection } = choice;
    const familyName = selection?.kind === "item" ? open : selection?.name ?? null;
    const family = families.find((s) => s.name === familyName);
    const selected = selection === null
        ? total
        : selection.kind === "family"
            ? family?.values ?? null
            : family?.items.find((i) => i.name === selection.name)?.values ?? null;

    const onFamily = (name: string) => onChoice(name === open ? NO_CHOICE : { open: name, selection: { kind: "family", name } });
    const onItem = (familyName: string, item: string) =>
        onChoice({
            open: familyName,
            selection: selection?.kind === "item" && selection.name === item ? { kind: "family", name: familyName } : { kind: "item", name: item },
        });
    const crumbs = crumbsOf(choice, onChoice, w.allItems);
    // The item whose side panel is open
    const [details, setDetails] = useState<string | null>(null);

    return (
        <div className="grid grid-cols-1 gap-(--grid-gap) min-[1400px]:h-[36rem] min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <FamilyList families={families} total={total} k={k} open={open} selection={selection} onFamily={onFamily} onItem={onItem} onDetails={setDetails} measure={measure} onMeasure={onMeasure} />
            <ItemPanel item={details} period={period} filters={filters} onClose={() => setDetails(null)} />
            <div className="flex min-h-0 flex-col gap-(--grid-gap)">
                <PartnerPanel period={period} selection={selection} crumbs={crumbs} selected={selected && inMeasure(selected, measure)} filters={filters} measure={measure} />
                <RetailerReachCard period={period} selection={selection} filters={filters} />
            </div>
        </div>
    );
}

/** One count of the reach card, with its hover and, under it, a tag or a note. */
function ReachTile({ title, value, tone, hint, children }: { title: string; value: string; tone?: "good" | "bad"; hint: string; children?: ReactNode }) {
    const color = tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-emphasis-foreground";
    return (
        <div className="grid min-w-0 content-start gap-y-0.5" title={hint}>
            <span className="truncate text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">{title}</span>
            <span className={`font-numeric text-400 leading-400 font-bold ${color}`}>{value}</span>
            {children}
        </div>
    );
}

/**
 * Under Partners: the retailers that buy the choice from the distributors (the sell-out) with the
 * change against the same days last year, the new ones and the ones that stopped, as Retailers
 * counts them (`item-retailers.ts`), and a bar of the new against the stopped with the net.
 */
function RetailerReachCard({ period, selection, filters }: { period: Period; selection: contosoItemPartners.Selection; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoItemRetailers.kpisQuery(period, selection, filters) });
    const k = rowsOf<contosoItemRetailers.RetailerKpis>(result.data)[0];
    const sameDays = k?.same_days_label ?? String(new Date().getFullYear() - 1);
    const whole = (v: number | null) => formatWhole(v, culture);
    const gained = k?.new ?? 0;
    const stopped = k?.lost ?? 0;
    const net = gained - stopped;
    const moved = gained + stopped;

    return (
        <section className="rounded-card border border-border bg-card px-5 py-4" aria-label={w.retailers}>
            <div className="flex min-w-0 items-baseline gap-x-3">
                <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">{w.retailers}</h2>
                <span className="truncate text-100 leading-100 text-muted-foreground">{w.retailersNote}</span>
            </div>
            {result.data?.status === "error" ? (
                <p role="alert" className="mt-3 text-200 leading-200 text-foreground"><ErrorText message={result.data.error.message} /></p>
            ) : !k ? (
                <div className="mt-3 h-20 animate-pulse rounded-md bg-hover" aria-busy="true" />
            ) : (
                <>
                    <div className="mt-3 grid grid-cols-3 gap-x-4">
                        <ReachTile title={w.kpiRetailers} value={whole(k.retailers)} hint={`${sameDays}: ${whole(k.retailers_prior)}`}>
                            <Tag value={k.retailers_index} base={k.retailers_prior} label={`${sameDays}: ${whole(k.retailers_prior)}`} />
                        </ReachTile>
                        <ReachTile title={w.kpiNewRetailers} value={gained ? `+${whole(gained)}` : whole(gained)} tone={gained ? "good" : undefined} hint={w.newRetailersNote} />
                        <ReachTile title={w.kpiStoppedRetailers} value={stopped ? `−${whole(stopped)}` : whole(stopped)} tone={stopped ? "bad" : undefined} hint={w.stoppedRetailersNote} />
                    </div>
                    {moved > 0 && (
                        <div className="mt-3 flex items-center gap-3">
                            <span className="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-accent" aria-hidden="true">
                                <span className="h-full bg-good" style={{ width: `${(gained / moved) * 100}%` }} />
                                <span className="h-full bg-bad" style={{ width: `${(stopped / moved) * 100}%` }} />
                            </span>
                            <span className={`shrink-0 font-numeric text-200 leading-200 font-semibold ${net > 0 ? "text-good" : net < 0 ? "text-bad" : "text-muted-foreground"}`}>
                                {net > 0 ? "+" : net < 0 ? "−" : ""}{whole(Math.abs(net))} {w.net}
                            </span>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/** True while the address shows the retailers of Contoso → Items. */
function useRetailersOpen(): boolean {
    const [isOpen, setIsOpen] = useState(() => window.location.hash === RETAILERS_HASH);
    useEffect(() => {
        const onChange = () => {
            const now = window.location.hash === RETAILERS_HASH;
            setIsOpen(now);
            if (now) window.scrollTo({ top: 0 });
        };
        window.addEventListener("hashchange", onChange);
        return () => window.removeEventListener("hashchange", onChange);
    }, []);
    return isOpen;
}

/**
 * Contoso → Items: Contoso's own sales by product family and item, never the sell-out;
 * "Retailers" opens the distributors' sales to the retailers of the choice, the sell-out only
 * (`retailers.tsx`), at `#contoso/items/retailers`,
 * under the same period and filters. A new period keeps the choice; new filters clear it, as the
 * choice can fall outside them. A link to the retailers opened from outside shows every item.
 */
export function ContosoItemsPage() {
    const { culture } = useViewer();
    const w = words(culture);
    const { period, filters, setPeriod } = useContoso();
    // The choice belongs to one set of filters: new filters clear it
    const [held, setHeld] = useState<{ choice: Choice; filters: Filters }>({ choice: NO_CHOICE, filters });
    const choice = held.filters === filters ? held.choice : NO_CHOICE;
    const setChoice = (next: Choice) => setHeld({ choice: next, filters });
    const retailersOpen = useRetailersOpen();
    // Value or Quantity: the list, Partners and the sales of the card follow it
    const [measure, setMeasure] = useState<Measure>("value");

    // The sales of the card and its weeks follow the choice of the list
    const kpis = useSemanticModelQuery({ connection, query: contosoItemsKpis.query(period, filters, choice.selection) });
    const table = useSemanticModelQuery({ connection, query: contosoItemsTable.query(period, filters) });
    // The weeks of this year, for the chart of the card
    const weeks = useSemanticModelQuery({ connection, query: contosoSalesWeeks.query(filters, choice.selection) });
    const weekRows = useMemo(() => (weeks.data && weeks.data.status !== "error" ? rowsOf<contosoSalesWeeks.SalesWeek>(weeks.data) : null), [weeks.data]);

    const k = rowsOf<Kpis>(kpis.data)[0];
    const { families, total } = useMemo(
        () => toFamilies(rowsOf<contosoItemsTable.ItemRow>(table.data), w.filterBlank),
        [table.data, w.filterBlank],
    );

    if (retailersOpen) {
        return (
            <div className="flex flex-col gap-(--grid-gap)">
                <PeriodBar period={period} onChange={setPeriod} />
                <RetailersView
                    period={period}
                    filters={filters}
                    selection={choice.selection}
                    crumbs={[{ label: w.tabItems, href: "#contoso/items" }, ...crumbsOf(choice, setChoice, w.allItems)]}
                />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <PeriodBar period={period} onChange={setPeriod} />

            {kpis.data?.status === "error" ? (
                <QueryError message={kpis.data.error.message} />
            ) : !k ? (
                <Skeleton className="h-72 lg:h-60" />
            ) : (
                <ItemsFigures k={k} period={period} filters={filters} weeks={weekRows} measure={measure} chosen={choice.selection?.name ?? null} />
            )}

            {table.data?.status === "error" ? (
                <QueryError message={table.data.error.message} />
            ) : !table.data || !k ? (
                <Skeleton className="h-80" />
            ) : (
                <FamiliesAndPartners families={families} total={total} k={k} period={period} filters={filters} choice={choice} onChoice={setChoice} measure={measure} onMeasure={setMeasure} />
            )}
        </div>
    );
}
