import { useState, type ComponentType } from "react";
import { Banknote, FileText, Package, Percent, Undo2 } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { FIGURE_DESCRIPTION, formatChange, formatDate, formatEuro, formatMonth, formatShare, formatWhole, words } from "@/lib/format";
import type { Figure as AnyFigure } from "@/queries/contoso/figure-detail";
import type { Filters } from "@/queries/contoso/filters";
import { inPeriod, isOneMonth, isThisMonth, isYear, type Period } from "@/queries/contoso/period";
import { returned, type SalesKpis } from "@/queries/contoso/sales-kpis";
import type { SalesMonth } from "@/queries/contoso/sales-months";

import { FigurePanel } from "./figure-panel";
import { Dot } from "./parts";

/** The figures of Other figures: every figure of the side panel but the products per invoice, which Items shows. */
type Figure = Exclude<AnyFigure, "per_invoice">;

const PRIOR = {
    gross_profit: "gross_profit_prior", products: "products_prior", payments: "payments_prior", invoices: "invoices_prior", returns: "returns_prior",
} as const satisfies Record<Figure, keyof SalesMonth>;

interface Row {
    key: Figure;
    icon: ComponentType<{ className?: string }>;
    title: string;
    value: string;
    full?: string;
    /** What the value covers, such as the margin, beside the name. */
    note?: string;
    /** A note across the row, such as the payments under a filter on the items. */
    warning?: string;
    prior: string;
    priorFull?: string;
    /** The amount the change compares with: no change without one, as the model counts a blank base as +100%. */
    base: number | null;
    change: number | null;
    upIsBad?: boolean;
    /** For Month the best or the lowest month, for Year the whole of last year. */
    extra?: { value: string; full?: string; sub?: string };
    format: (v: number | null) => string;
}

/** The height of a bar in percent of the tallest, at least a dot for a value above zero. */
function barHeight(value: number | null, max: number): string {
    return value === null || value === 0 ? "0%" : `${Math.max(14, (Math.abs(value) / max) * 100)}%`;
}

/**
 * The months of this year as twelve rounded bars on one scale: this year's value solid in front of
 * a light bar of the whole same month last year, so the light part above a bar is the distance to
 * last year. The months of the period stand at full strength and the other months faded; a month
 * still to come shows last year only. Both values of each month on hover.
 */
function MonthBars({ values, priors, names, period, format }: {
    values: (number | null)[];
    priors: (number | null)[];
    names: string[];
    period: Period;
    format: (v: number | null) => string;
}) {
    const lastYear = new Date().getFullYear() - 1;
    const max = Math.max(1, ...values.map((v) => Math.abs(v ?? 0)), ...priors.map((v) => Math.abs(v ?? 0)));
    return (
        <span className="flex h-7 items-end gap-1" aria-hidden="true">
            {values.map((v, i) => (
                <span
                    key={i}
                    title={`${names[i]}: ${format(v)}
${lastYear}: ${format(priors[i])}`}
                    className={`relative h-full flex-1 ${inPeriod(period, i + 1) ? "" : "opacity-35"}`}
                >
                    <span className="absolute inset-x-0 bottom-0 rounded-full bg-last-year" style={{ height: barHeight(priors[i], max) }} />
                    <span className="absolute inset-x-0 bottom-0 rounded-full bg-this-year" style={{ height: barHeight(v, max) }} />
                </span>
            ))}
        </span>
    );
}

/** The change against the same days last year as a small pill, green or red; `upIsBad` turns it round, as for returns. */
function ChangePill({ value, base, upIsBad, title }: { value: number | null; base: number | null; upIsBad?: boolean; title: string }) {
    const { culture } = useViewer();
    if (value === null || !base) return <span />;
    const tone = value === 0 ? "bg-muted text-muted-foreground" : (value > 0) !== Boolean(upIsBad) ? "bg-good/10 text-good" : "bg-bad/10 text-bad";
    return (
        <span className={`justify-self-end whitespace-nowrap rounded-full px-2 py-0.5 font-numeric text-100 leading-100 font-semibold md:justify-self-center ${tone}`} title={title}>
            {formatChange(value, culture)}
        </span>
    );
}

/**
 * The other five figures of Contoso → Sales as one small table: the names of the comparisons
 * stand once in the head, so a row holds its numbers only. Each row shows the name in a tinted
 * square with what the value covers beside it, the value, the same days last year, the change
 * against them as a pill, for one month the best month (the lowest for the returns) and for the
 * whole year the whole of last year, and the months of this year as small rounded bars against the
 * same months last year. Other months and
 * Pick dates have no third comparison, so its column is left out. In a narrow card a row keeps the name, the value and the
 * pill; the other columns join in a card of 55rem or more.
 */
export function SalesFigures({ k, period, filters, months, itemFiltered }: {
    k: SalesKpis;
    period: Period;
    filters: Filters;
    /** Null while the months load. */
    months: SalesMonth[] | null;
    itemFiltered: boolean;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    // The figure whose side panel is open
    const [open, setOpen] = useState<Figure | null>(null);
    const withBest = isOneMonth(period);
    const withYear = !withBest && isYear(period);
    const withExtra = withBest || withYear;
    // Every amount in full, as the rows have the room
    const full = (v: number | null) => formatEuro(v, culture);
    const whole = (v: number | null) => formatWhole(v, culture);
    const days = `${k.days_label ?? ""} ${whole(k.days_passed)} / ${whole(k.days_total)}`;
    const lastYear = new Date().getFullYear() - 1;
    const yearDates = `${formatDate(new Date(lastYear, 0, 1), culture)} – ${formatDate(new Date(lastYear, 11, 31), culture, true)}`;
    // The head of the third comparison names it once; what it covers stands in its hover
    const extraHead = withBest
        ? { label: k.best_label, title: `${k.best_label ?? ""} ${w.lastTwelveMonths}${isThisMonth(period) ? ` · ${w.thisMonthSoFar}: ${days}` : ""}` }
        : { label: `${k.prior_label ?? ""} (${w.wholeYear})`, title: `${k.prior_label ?? ""} (${w.wholeYear}): ${yearDates}` };
    const dates = `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;
    const extra = (best: Row["extra"], year: Row["extra"]) => (withBest ? best : withYear ? year : undefined);
    const margin = (v: number | null) => `${k.margin_label ?? ""} ${formatShare(v, culture)}`;

    const rows: Row[] = [
        {
            key: "gross_profit", icon: Percent, title: w.kpiGrossProfit, value: full(k.gross_profit), full: full(k.gross_profit),
            note: margin(k.margin),
            prior: full(k.gross_profit_prior), priorFull: full(k.gross_profit_prior), base: k.gross_profit_prior, change: k.gross_profit_index,
            extra: extra(
                { value: formatShare(k.margin_best, culture), sub: k.margin_label ?? undefined },
                { value: full(k.gross_profit_last_year), full: full(k.gross_profit_last_year), sub: margin(k.margin_last_year) },
            ),
            format: full,
        },
        {
            key: "products", icon: Package, title: w.kpiPresence, value: whole(k.products), note: k.products_label ?? undefined,
            prior: whole(k.products_prior), base: k.products_prior, change: k.products_index,
            extra: extra({ value: whole(k.products_best) }, { value: whole(k.products_last_year) }),
            format: whole,
        },
        {
            key: "payments", icon: Banknote, title: w.kpiPayments, value: full(k.payments), full: full(k.payments),
            warning: itemFiltered ? w.paymentsNoItem : undefined,
            prior: full(k.payments_prior), priorFull: full(k.payments_prior), base: k.payments_prior, change: k.payments_index,
            extra: extra(
                { value: full(k.payments_best), full: full(k.payments_best) },
                { value: full(k.payments_last_year), full: full(k.payments_last_year) },
            ),
            format: full,
        },
        {
            key: "invoices", icon: FileText, title: w.kpiInvoices, value: whole(k.invoices),
            prior: whole(k.invoices_prior), base: k.invoices_prior, change: k.invoices_index,
            extra: extra({ value: whole(k.invoices_best) }, { value: whole(k.invoices_last_year) }),
            format: whole,
        },
        {
            key: "returns", icon: Undo2, title: w.kpiReturns, value: full(returned(k.returns)), full: full(returned(k.returns)),
            prior: full(returned(k.returns_prior)), priorFull: full(returned(k.returns_prior)), base: k.returns_prior, change: k.returns_index, upIsBad: true,
            // The head names the best month; the returns compare with the lowest, so the cell names it
            extra: extra(
                { value: full(returned(k.returns_lowest)), full: full(returned(k.returns_lowest)), sub: k.lowest_label ?? undefined },
                { value: full(returned(k.returns_last_year)), full: full(returned(k.returns_last_year)) },
            ),
            format: (v) => full(returned(v)),
        },
    ];

    // Plain class strings: cn (tailwind-merge) reads the app's sizes text-100 and text-200 as colours.
    // Every column of numbers has one width, so the heads stand evenly over the rows
    const grid = withExtra
        ? "grid grid-cols-[1.75rem_minmax(0,1fr)_auto_auto] gap-x-3 @min-[55rem]:grid-cols-[1.75rem_minmax(9rem,1fr)_repeat(4,7.5rem)_minmax(7.5rem,11rem)] @min-[55rem]:gap-x-4"
        : "grid grid-cols-[1.75rem_minmax(0,1fr)_auto_auto] gap-x-3 @min-[55rem]:grid-cols-[1.75rem_minmax(9rem,1fr)_repeat(3,7.5rem)_minmax(7.5rem,11rem)] @min-[55rem]:gap-x-4";
    const head = "text-100 leading-100 font-semibold text-muted-foreground";
    const ordered = months ? [...months].sort((a, b) => a.month - b.month) : [];
    const names = ordered.map((m) => formatMonth(new Date(lastYear + 1, m.month - 1, 1), culture));

    return (
        <section className="rounded-card border border-border bg-card p-4" aria-label={w.otherFigures}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="text-300 leading-300 font-bold text-emphasis-foreground">{w.otherFigures}</h2>
                <p className="flex items-center gap-3 text-100 leading-100 text-muted-foreground" aria-hidden="true">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-1.5 rounded-full bg-this-year" />{lastYear + 1}</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-1.5 rounded-full bg-last-year" />{lastYear} ({w.wholeMonth})</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-1.5 rounded-full bg-this-year opacity-35" />{w.otherMonths}</span>
                </p>
            </div>

            <div className="@container">
                {/* The heads stand on one line at the foot of the head row; a head wider than its column wraps.
                    In a wide card every head and value stands in the middle of its column, so the columns of
                    one width read evenly */}
                <div className={`${grid} mt-2 hidden items-end border-b border-strong-border pb-1.5 @min-[55rem]:grid`}>
                    <span />
                    <span />
                    {/* The years name their columns, with the dot of their colour, as in Day by day */}
                    <span className={`${head} inline-flex cursor-help items-center justify-end gap-1 @min-[55rem]:justify-center`} title={`${w.valueHint}: ${dates}`}><Dot series="this" />{lastYear + 1}</span>
                    <span className={`${head} inline-flex cursor-help items-center justify-end gap-1 @min-[55rem]:justify-center`} title={`${k.same_days_label ?? ""}: ${w.sameDaysHint}`}><Dot series="last" />{lastYear}</span>
                    <span className={`${head} cursor-help text-center`} title={w.changeHint}>{w.change}</span>
                    {withExtra && <span className={`${head} cursor-help text-right @min-[55rem]:text-center`} title={extraHead.title}>{extraHead.label}</span>}
                    <span />
                </div>

                <ul>
                    {rows.map((r) => (
                        <li key={r.key} className="border-b border-border last:border-b-0">
                            {/* A tap on the row opens its side panel */}
                            <button
                                type="button"
                                onClick={() => setOpen(r.key)}
                                aria-haspopup="dialog"
                                title={w.figureOpen}
                                className={`pointer-coarse:min-h-11 ${grid} w-full items-center rounded-lg py-2 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                            >
                                <span className="grid size-7 place-items-center rounded-lg bg-muted text-brand-foreground">
                                    <r.icon className="size-3.5" aria-hidden="true" />
                                </span>
                                <span className="min-w-0 truncate text-200 leading-200" title={`${r.title}: ${w[FIGURE_DESCRIPTION[r.key]]}`}>
                                    <span className="font-semibold text-foreground">{r.title}</span>
                                    {r.note && <span className="text-muted-foreground"> · {r.note}</span>}
                                </span>
                                <span className="whitespace-nowrap text-right font-numeric text-300 leading-300 font-semibold text-emphasis-foreground @min-[55rem]:text-center" title={`${r.title} · ${dates}`}>{r.value}</span>
                                <span className="hidden whitespace-nowrap text-right font-numeric text-200 leading-200 text-foreground @min-[55rem]:block @min-[55rem]:text-center" title={`${r.title} · ${k.same_days_label ?? ""}`}>{r.prior}</span>
                                <ChangePill value={r.change} base={r.base} upIsBad={r.upIsBad} title={`${r.title} · ${w.changeHint}`} />
                                {withExtra && (
                                    <span className="hidden text-right @min-[55rem]:block @min-[55rem]:text-center">
                                        <span className="block whitespace-nowrap font-numeric text-200 leading-200 text-foreground" title={`${r.title} · ${extraHead.title}`}>{r.extra?.value ?? "–"}</span>
                                        {r.extra?.sub && <span className="block truncate text-100 leading-100 text-muted-foreground">{r.extra.sub}</span>}
                                    </span>
                                )}
                                <span className="hidden @min-[55rem]:block">
                                    {months
                                        ? <MonthBars values={ordered.map((m) => m[r.key])} priors={ordered.map((m) => m[PRIOR[r.key]])} names={names} period={period} format={r.format} />
                                        : <span className="block h-7 animate-pulse rounded-md bg-hover" />}
                                </span>
                            </button>
                            {r.warning && <p className="-mt-1 pb-2 pl-10 text-100 leading-100 text-muted-foreground">{r.warning}</p>}
                        </li>
                    ))}
                </ul>
            </div>

            <FigurePanel
                row={rows.find((r) => r.key === open) ?? null}
                period={period}
                filters={filters}
                sameDaysLabel={k.same_days_label}
                onClose={() => setOpen(null)}
            />
        </section>
    );
}
