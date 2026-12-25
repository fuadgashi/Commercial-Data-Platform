import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatEuro, formatMonth, formatShare, formatWeekday, formatWhole, planShare, toModelDate, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { cn } from "@/lib/utils";
import { connection, contosoDayPartners, contosoFilters, contosoPeriod, contosoSalesDays, contosoSalesKpis, contosoSalesMonths } from "@/queries";

import { Bars, Dot, QueryError, Skeleton, Tag, type Series } from "./parts";
import { PeriodBar } from "./period-picker";
import { SalesFigures } from "./sales-figures";
import { SalesHero } from "./sales-hero";

type Period = contosoPeriod.Period;
type Kpis = contosoSalesKpis.SalesKpis;
type Filters = contosoFilters.Filters;
const returned = contosoSalesKpis.returned;

/** A day of the model as a local date: the model hands over midnight without a zone. */
function localDay(value: unknown): Date | null {
    const d = toModelDate(value);
    return d && !Number.isNaN(d.getTime()) ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : null;
}

// ---------------------------------------------------------------------------------------------
// The days or the months: one list

interface Bucket {
    key: string;
    /** The first and the last day the bucket covers inside the period, for the partners. */
    from: Date;
    to: Date;
    /** The short label in the list, such as "07" or "Dec". */
    label: string;
    /** The weekday under the day in the list; empty for a month. */
    sub: string;
    /** A working day or a month: shown in the list even without sales. */
    listed: boolean;
    row: contosoSalesDays.SalesDay;
}

function toBuckets(rows: contosoSalesDays.SalesDay[], grain: "day" | "month", period: Period, culture: string): Bucket[] {
    if (grain === "day") {
        return rows.flatMap((row) => {
            const day = localDay(row.date);
            if (!day) return [];
            return [{
                key: contosoPeriod.inputDate(day),
                from: day,
                to: day,
                label: String(day.getDate()).padStart(2, "0"),
                sub: formatWeekday(day, culture),
                listed: row.sales !== null || row.working_day === 1,
                row,
            }];
        });
    }
    const year = period.from.getFullYear();
    return rows.flatMap((row) => {
        if (row.month === null || row.month === undefined) return [];
        const first = new Date(year, row.month - 1, 1);
        const last = new Date(year, row.month, 0);
        return [{
            key: `m${row.month}`,
            from: first < period.from ? period.from : first,
            to: last > period.to ? period.to : last,
            label: formatMonth(first, culture),
            sub: "",
            listed: true,
            row,
        }];
    });
}

/** The figures of a row of the list, of a partner under an open row, and of the total. */
interface Figures {
    sales: number | null;
    prior: number | null;
    plan?: number | null;
    /** The change against the same days last year, from the model. */
    prior_index?: number | null;
    /** The change against the plan to date, from the model. */
    plan_index?: number | null;
    margin: number | null;
    partners?: number | null;
    products: number | null;
    invoices: number | null;
    returns: number | null;
}

/**
 * A column after the bars; `wide` columns join in a wide card; `strong` values are bold; `hint`
 * is the hover; `tag` stands under the value.
 */
interface Column {
    header: ReactNode;
    /** What the column holds, the hover of its head and of its values. */
    hint: string;
    wide: boolean;
    strong?: boolean;
    value: (f: Figures) => string;
    tag?: (f: Figures) => ReactNode;
}

/**
 * The label, the bars, this year's sales and the margin on a phone; the prior year, the plan, the
 * partners, the products, the invoices and the returns join in a card of 55rem or more. There the bars take two and a half shares of the free
 * width and every value column one, all of one width, so the values spread out instead of the bars. Plain class
 * strings: `cn` (tailwind-merge) reads the app's sizes `text-100` and `text-200` as colours and
 * drops them beside a colour.
 */
const GRID = "grid grid-cols-[2.25rem_minmax(0,1fr)_5.5rem_3.25rem_1rem] items-center gap-x-3 @max-[18rem]:grid-cols-[2.25rem_minmax(0,1fr)_5rem_2.75rem_1rem] @max-[18rem]:gap-x-1.5 @min-[55rem]:grid-cols-[2.5rem_minmax(4rem,2.5fr)_repeat(8,minmax(4.75rem,1fr))_1rem]";
/** A row without sales: the label, then one note across every other column. */
const NO_SALES_SPAN = "col-span-4 @min-[55rem]:col-span-10";
const WIDE = "hidden @min-[55rem]:block";

/** The columns after the bars: the sales of this year, the plan and the prior year, in full, then the rest, each with what it holds on hover. */
function columnsOf(k: Kpis, culture: string): Column[] {
    const w = words(culture);
    const year = new Date().getFullYear();
    const full = (v: number | null | undefined) => formatEuro(v ?? null, culture);
    const whole = (v: number | null | undefined) => formatWhole(v ?? null, culture);
    const head = (series: Series, text: ReactNode) => <span className="inline-flex items-center gap-1"><Dot series={series} />{text}</span>;
    // This year, then the plan, then last year
    return [
        { header: head("this", year), hint: w.hintSales, wide: false, strong: true, value: (f) => full(f.sales) },
        {
            header: head("plan", w.plan), hint: w.hintPlan, wide: true, value: (f) => full(f.plan),
            tag: (f) => <Tag value={f.plan_index} base={f.plan} label={k.plan_label ?? ""} />,
        },
        {
            header: head("last", year - 1), hint: `${k.same_days_label ?? ""}: ${w.sameDaysHint}`, wide: true, value: (f) => full(f.prior),
            tag: (f) => <Tag value={f.prior_index} base={f.prior} label={k.same_days_label ?? ""} />,
        },
        { header: k.margin_label, hint: w.hintMargin, wide: false, value: (f) => formatShare(f.margin, culture) },
        { header: k.partners_label, hint: w.hintPartners, wide: true, value: (f) => (f.partners === undefined ? "" : whole(f.partners)) },
        { header: k.products_label, hint: w.descProducts, wide: true, value: (f) => whole(f.products) },
        { header: k.invoices_label, hint: w.descInvoices, wide: true, value: (f) => whole(f.invoices) },
        { header: k.returns_label, hint: w.descReturns, wide: true, value: (f) => (f.returns === null ? "–" : full(returned(f.returns))) },
    ];
}

/** The bars, with every full amount on hover. */
function SalesCell({ f, max, open }: { f: Figures; max: number; open?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    const hover = [
        `${year}: ${formatEuro(f.sales, culture)}`,
        `${year - 1}: ${formatEuro(f.prior, culture)}`,
        `${w.plan}: ${formatEuro(f.plan ?? null, culture)}`,
    ].join("\n");
    return (
        <span className="min-w-0" title={hover}>
            <Bars f={f} max={max} withPlan open={open} />
        </span>
    );
}

/** The largest value the bars of these figures draw, so the bars share one scale. */
function maxOf(rows: Figures[]): number {
    return Math.max(1, ...rows.flatMap((f) => [f.sales ?? 0, f.prior ?? 0, f.plan ?? 0]));
}

/** The values of a row in their columns. */
function Cells({ f, columns, tone }: { f: Figures; columns: Column[]; tone: "row" | "partner" | "total" }) {
    const size = tone === "partner" ? "text-[11px] leading-3" : "text-200 leading-200";
    return (
        <>
            {columns.map((c, j) => {
                const color = tone === "total" || c.strong ? "text-emphasis-foreground" : tone === "partner" ? "text-muted-foreground" : "text-foreground";
                const weight = tone === "total" || c.strong ? "font-semibold" : "";
                const value = <span className={`whitespace-nowrap font-numeric ${size} ${weight} ${color}`} title={c.hint}>{c.value(f)}</span>;
                return c.tag ? (
                    <span key={j} className={`${c.wide ? "hidden @min-[55rem]:flex" : "flex"} flex-col items-end`}>{value}{c.tag(f)}</span>
                ) : (
                    <span key={j} className={`${c.wide ? WIDE : ""} text-right`}>{value}</span>
                );
            })}
        </>
    );
}

/** The partners that bought on the open day or in the open month, the largest first, with bars of their own scale. */
function Partners({ bucket, columns, filters }: { bucket: Bucket; columns: Column[]; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoDayPartners.query(bucket.from, bucket.to, filters) });
    const rows = rowsOf<contosoDayPartners.DayPartner>(result.data);
    const max = maxOf(rows);

    return (
        <div className="mb-1.5 rounded-lg bg-hover px-1 py-1.5">
            <p className="px-1 pb-0.5 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">{w.partnersWhoBought}</p>
            {result.data?.status === "error" ? (
                <p role="alert" className="mt-2 px-1 text-200 leading-200 text-foreground"><ErrorText message={result.data.error.message} /></p>
            ) : !result.data ? (
                <div className="mx-1 mt-2 h-10 animate-pulse rounded-md bg-hover" aria-busy="true" />
            ) : (
                <ul>
                    {rows.map((p, i) => (
                        <li key={`${p.name}-${i}`} className={`${GRID} px-1 py-1`}>
                            <span />
                            <span className="grid min-w-0 gap-y-0.5">
                                <span className="truncate text-[11px] leading-3 font-medium text-foreground" title={p.name ?? undefined}>{p.name ?? "–"}</span>
                                <SalesCell f={p} max={max} />
                            </span>
                            <Cells f={{ ...p, partners: undefined }} columns={columns} tone="partner" />
                            <span />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/**
 * The days of the period, or its months: one row each with the nested bars of this year, the same
 * days last year and the plan to date, and the amounts in narrow columns beside them, short
 * with their unit and in full on hover, the changes as tags under last year and the plan. Tapping
 * a row opens the partners that bought. The days show seven rows of 44px at a time and the months
 * six rows of 40px, and the rest scrolls.
 */
function DayList({ buckets, k, grain, period, filters, open, onOpen }: {
    buckets: Bucket[];
    k: Kpis;
    grain: "day" | "month";
    period: Period;
    filters: Filters;
    open: string | null;
    onOpen: (key: string | null) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const columns = columnsOf(k, culture);
    const listed = buckets.filter((b) => b.listed);
    // A day of last year can be many times a day of this year, so the days take their scale from this
    // year's sales and the plan of the days shown; a longer bar of last year stops at the end of the row
    const max = grain === "day"
        ? Math.max(1, ...listed.flatMap((b) => [b.row.sales ?? 0, b.row.plan ?? 0]))
        : maxOf(buckets.map((b) => b.row));
    const title = grain === "day" ? w.listByDay : w.listByMonth;
    // Every row has a fixed height, so seven days or six months are a fixed height too: a day holds
    // its date over its weekday, a month one line; each row adds its 1px border
    const rowHeight = grain === "month" ? "h-10" : "h-11";
    const listHeight = grain === "month" ? "max-h-[15.375rem]" : "max-h-[19.6875rem]";
    const total: Figures = {
        sales: k.sales, prior: k.sales_prior, prior_index: k.sales_index, plan: k.plan, plan_index: k.plan_index,
        margin: k.margin, partners: k.partners, products: k.products, invoices: k.invoices, returns: k.returns,
    };

    return (
        <section className="rounded-card border border-border bg-card p-5" aria-label={title}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="text-400 leading-400 font-bold text-emphasis-foreground">{title}</h2>
                <p className="text-200 leading-200 text-muted-foreground">{grain === "day" ? w.openDay : w.openMonth}</p>
            </div>

            <div className="@container">
                <div className={`${GRID} mt-3 border-b border-border px-1 pb-1.5 text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground`}>
                    <span>{grain === "day" ? w.dayColumn : w.monthColumn}</span>
                    <span className="cursor-help" title={w.hintBars}>{w.salesColumn}</span>
                    {columns.map((c, j) => <span key={j} className={`${c.wide ? WIDE : ""} cursor-help whitespace-nowrap text-right`} title={c.hint}>{c.header}</span>)}
                    <span />
                </div>

                <ul className={`${listHeight} overflow-y-auto overscroll-contain`}>
                    {listed.map((b) => {
                        const r = b.row as Figures;
                        const isOpen = b.key === open;
                        const label = (
                            <span className="leading-tight">
                                <span className={`block text-200 leading-200 ${isOpen ? "font-bold text-emphasis-foreground" : "font-medium text-foreground"}`}>{b.label}</span>
                                {b.sub && <span className="block text-100 leading-100 text-muted-foreground">{b.sub}</span>}
                            </span>
                        );
                        if (r.sales === null) {
                            return (
                                <li key={b.key} className={`${GRID} ${rowHeight} border-b border-border px-1 py-1.5`}>
                                    {label}
                                    <span className={`${NO_SALES_SPAN} text-200 leading-200 text-muted-foreground`}>{w.noSales}</span>
                                </li>
                            );
                        }
                        return (
                            <li key={b.key} className="border-b border-border">
                                {/* The open row stands out: shaded, with a bar of the brand on the left and its label in bold */}
                                <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    onClick={() => onOpen(isOpen ? null : b.key)}
                                    className={`pointer-coarse:min-h-11 ${GRID} ${rowHeight} w-full rounded-lg px-1 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isOpen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-hover"}`}
                                >
                                    {label}
                                    <SalesCell f={r} max={max} open={isOpen} />
                                    <Cells f={r} columns={columns} tone="row" />
                                    <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
                                </button>
                                {isOpen && <Partners bucket={b} columns={columns} filters={filters} />}
                            </li>
                        );
                    })}
                </ul>

                <div className={`${GRID} px-1 pt-2.5`}>
                    <span className="text-200 leading-200 font-semibold text-emphasis-foreground">{w.total}</span>
                    <span className="min-w-0 text-100 leading-100 text-muted-foreground">
                        {contosoPeriod.isThisMonth(period) && (
                            // The plan column holds the plan to date; the note names the plan of the whole month and the share of it due by today
                            <span className="inline-flex flex-wrap items-center gap-x-1.5">
                                <Dot series="plan" />
                                {k.plan_label} ({w.wholeMonth}) <span className="font-numeric">{formatEuro(k.plan_month, culture)}</span>
                                · {formatShare(planShare(k.plan, k.plan_month), culture)} {w.byToday}
                            </span>
                        )}
                    </span>
                    <Cells f={total} columns={columns} tone="total" />
                    <span />
                </div>
            </div>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/** Contoso → Sales: Contoso's own sales from Business Central, never the sell-out. */
export function ContosoSalesPage() {
    const { culture } = useViewer();
    const { period, filters, setPeriod } = useContoso();
    const grain = contosoPeriod.daysIn(period) > contosoPeriod.MAX_DAYS ? "month" : "day";
    // The open row belongs to one period and one set of filters: a change of either closes it
    const scope = JSON.stringify([contosoPeriod.inputDate(period.from), contosoPeriod.inputDate(period.to), period.months, filters]);
    const [opened, setOpened] = useState<{ key: string; scope: string } | null>(null);
    const open = opened?.scope === scope ? opened.key : null;

    const kpis = useSemanticModelQuery({ connection, query: contosoSalesKpis.query(period, filters) });
    const days = useSemanticModelQuery({ connection, query: contosoSalesDays.query(period, grain, filters) });
    // The months of this year, whatever the period: the line of Sales and the small bars of the other five
    const months = useSemanticModelQuery({ connection, query: contosoSalesMonths.query(filters) });

    const k = rowsOf<Kpis>(kpis.data)[0];
    const monthRows = useMemo(() => (months.data ? rowsOf<contosoSalesMonths.SalesMonth>(months.data) : null), [months.data]);
    const monthsError = months.data?.status === "error" ? months.data.error.message : null;
    const buckets = useMemo(
        () => toBuckets(rowsOf<contosoSalesDays.SalesDay>(days.data), grain, period, culture),
        [days.data, grain, period, culture],
    );

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <PeriodBar period={period} onChange={setPeriod} />

            {kpis.data?.status === "error" ? (
                <QueryError message={kpis.data.error.message} />
            ) : !k ? (
                <>
                    <Skeleton className="h-96" />
                    <Skeleton className="h-80" />
                </>
            ) : (
                <>
                    <SalesHero k={k} period={period} months={monthRows} monthsError={monthsError} />
                    <SalesFigures k={k} period={period} filters={filters} months={monthsError ? [] : monthRows} itemFiltered={contosoFilters.filtersItems(filters)} />
                </>
            )}

            {days.data?.status === "error" ? (
                <QueryError message={days.data.error.message} />
            ) : !days.data || !k ? (
                <Skeleton className="h-80" />
            ) : (
                <DayList buckets={buckets} k={k} grain={grain} period={period} filters={filters} open={open} onOpen={(key) => setOpened(key === null ? null : { key, scope })} />
            )}
        </div>
    );
}
