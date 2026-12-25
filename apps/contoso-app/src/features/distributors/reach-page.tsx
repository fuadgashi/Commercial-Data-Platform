import { useState, type ReactNode } from "react";

import { Block, SidePanel } from "@/features/contoso/partners-page";
import { Bars, Dot, type Series } from "@/features/contoso/parts";
import { PeriodBar } from "@/features/contoso/period-picker";
import { Switch } from "@/features/contoso/retailers";
import { Figure, Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatDate, formatEuro, formatMonth, formatOneDecimal, formatPercent, formatWhole, shortItemNames, words } from "@/lib/format";
import { distributorsReach } from "@/queries";
import type {
    BandRetailer,
    BandProduct,
    Concentration,
    MovedRetailer,
    RetailerBand,
    RetailerBandGroup,
    RetailerMonth,
    RetailerSales,
    ProductBand,
    ProductRetailer,
    ReachKpis,
    ReachProduct,
} from "@/queries/distributors/reach";
import type { Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";

import { SearchBox } from "./sales-board";
import { HEAD, LIST_BOX, LIST_HEAD, matches, NOTE, ordered, type Sort } from "./shared";
import { SortHead } from "./sort";
import { useRows } from "./use-rows";

type ListKind = "more" | "new" | "stopped";
type Named = ReachProduct & { name: string };
type Products = { rows: Named[]; instead: ReactNode };

/** What the side panel shows: the retailers won and lost, the retailers of a band, the products of a reach band, or one product. */
type Panel =
    | { kind: "moved" }
    | { kind: "retailerBand"; group: RetailerBandGroup; sort: number; band: string }
    | { kind: "productBand"; sort: number; band: string }
    | { kind: "product"; product: ReachProduct; name: string; view: "bought" | "stopped" };

type Open = (panel: Panel) => void;

/** The cards of this page sit closer than the cards of the other pages, so the page fits on about one screen. */
const CARD = "flex min-w-0 flex-col gap-3 rounded-card border border-border bg-card p-4";
const CARD_TITLE = "text-300 leading-300 font-bold text-emphasis-foreground";
const PART_TITLE = "text-200 leading-200 font-bold text-emphasis-foreground";
/** The parts of one card stand side by side from 1024px wide, split by a thin line, and one under the other below. */
const PARTS = "grid gap-4 lg:gap-0 lg:divide-x lg:divide-border [&>*]:min-w-0 lg:[&>*]:px-4 lg:[&>*:first-child]:pl-0 lg:[&>*:last-child]:pr-0";
const ROW = "w-full rounded-md px-1.5 text-left text-100 leading-100 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** A shade of a colour of the theme, so the steps of a bar read in the light and the dark theme alike. */
const shade = (color: string, percent: number) => `color-mix(in srgb, var(${color}) ${percent}%, transparent)`;
/** The steps of a stacked bar, from the strongest to the weakest. */
const STEPS = [100, 70, 45, 25];

// ---------------------------------------------------------------------------------------------
// The parts

/** A card with its title and, beside the title, the takeaway built from its own figures. */
function Card({ title, story, children }: { title: string; story?: string | null; children: ReactNode }) {
    return (
        <section className={CARD} aria-label={title}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h2 className={CARD_TITLE}>{title}</h2>
                {story && <p className={NOTE}>{story}</p>}
            </div>
            {children}
        </section>
    );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <h3 className={PART_TITLE}>{title}</h3>
            {children}
        </div>
    );
}

interface Segment {
    key: string | number;
    label: string;
    value: number;
    color: string;
    onOpen?: () => void;
}

/** The key of a bar: a swatch, the label and the count of each part; a tap on a part opens it. */
function Key({ segments }: { segments: Segment[] }) {
    const { culture } = useViewer();
    return (
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
            {segments.map((s) => (
                <li key={s.key}>
                    <button type="button" onClick={s.onOpen} disabled={!s.onOpen} className={`${s.onOpen ? "pointer-coarse:min-h-11 pointer-coarse:min-w-11" : ""} inline-flex items-center gap-1 rounded ${NOTE} outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:hover:text-muted-foreground`}>
                        <span className="size-2 shrink-0 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                        {s.label}
                        <span className="font-numeric font-semibold text-foreground">{formatWhole(s.value, culture)}</span>
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** One bar split into its parts, each as wide as its share, with its key under it; a tap on a part opens it. */
function StackedBar({ label, segments }: { label?: string; segments: Segment[] }) {
    const { culture } = useViewer();
    const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
    if (total === 0) return null;
    return (
        <div className="grid gap-1">
            {label && <p className={NOTE}>{label}</p>}
            <div className="flex h-2.5 gap-px overflow-hidden rounded" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(", ")}>
                {segments.filter((s) => s.value > 0).map((s) => (
                    <button
                        key={s.key}
                        type="button"
                        onClick={s.onOpen}
                        disabled={!s.onOpen}
                        title={`${s.label}: ${formatWhole(s.value, culture)}`}
                        className="h-full shrink-0 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
                        style={{ width: `${(s.value / total) * 100}%`, background: s.color }}
                    />
                ))}
            </div>
            <Key segments={segments} />
        </div>
    );
}

/** A share of 0 to 100% as a thin bar on a track. */
function ShareTrack({ share, color = "bg-this-year" }: { share: number | null; color?: string }) {
    return (
        <span className="block h-3 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
            <span className={`block h-full rounded-sm ${color}`} style={{ width: `${Math.min(1, Math.max(0, share ?? 0)) * 100}%` }} />
        </span>
    );
}

/** A small figure of the strip: the label above, the value with its change beside it. */
function Stat({ label, value, children, onOpen, tip }: { label: string; value: string; children?: ReactNode; onOpen?: () => void; tip?: string }) {
    const body = (
        <>
            <span className={`block ${NOTE}`}>{label}</span>
            <span className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-numeric text-300 leading-300 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground">{value}</span>
                <span className="text-100 leading-100">{children}</span>
            </span>
        </>
    );
    const box = "min-w-0 px-3.5 py-2 text-left";
    return onOpen ? (
        <button type="button" aria-haspopup="dialog" onClick={onOpen} title={tip} className={`${box} outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}>{body}</button>
    ) : (
        <div className={box} title={tip}>{body}</div>
    );
}

// ---------------------------------------------------------------------------------------------
// A table that sorts by any column

interface Column<T> {
    id: string;
    head: string;
    /** The colour of the series of the column, as a dot before the head. */
    dot?: Series;
    tip?: string;
    value: (row: T) => string | number | null;
    show: (row: T) => ReactNode;
    /** Classes of the head and of the cells, such as a column hidden below 768px. */
    hide?: boolean;
}

/**
 * A table that scrolls inside its card under a sticky head; a tap on the head of a column orders the rows by it, the
 * highest first, a second tap the other way round. The first column is the name.
 */
function SortTable<T>({ rows, grid, columns, first, keyOf, onRow, tip, empty, height = "max-h-[26rem]" }: {
    rows: T[];
    grid: string;
    columns: Column<T>[];
    first: Sort<string>;
    keyOf: (row: T) => string;
    onRow?: (row: T) => void;
    tip?: (row: T) => string;
    empty: string;
    height?: string;
}) {
    const { culture } = useViewer();
    const [sort, setSort] = useState<Sort<string>>(first);
    const value = (row: T, key: string) => columns.find((c) => c.id === key)?.value(row) ?? null;
    const shown = ordered(rows, sort, value, culture);
    const cell = (c: Column<T>, i: number) => `${i === 0 ? "min-w-0" : "text-right font-numeric whitespace-nowrap"} ${c.hide ? "hidden md:grid" : "grid"} text-foreground`;
    return (
        <div className={`${height} overflow-y-auto overscroll-contain`} tabIndex={0}>
            <div className={`${grid} sticky top-0 z-10 items-end border-b border-strong-border bg-card px-1.5 py-1 ${HEAD}`}>
                {columns.map((c, i) => (
                    <SortHead key={c.id} id={c.id} label={c.head} tip={c.tip} sort={sort} onSort={setSort} end={i > 0} className={c.hide ? "hidden md:inline-flex" : "inline-flex"}>
                        {c.dot && <Dot series={c.dot} />}
                    </SortHead>
                ))}
            </div>
            <ul>
                {shown.map((r) => {
                    const body = columns.map((c, i) => <span key={c.id} className={cell(c, i)}>{c.show(r)}</span>);
                    return (
                        <li key={keyOf(r)} className="border-b border-border last:border-b-0" title={tip?.(r)}>
                            {onRow ? (
                                <button type="button" aria-haspopup="dialog" onClick={() => onRow(r)} className={`pointer-coarse:min-h-11 ${grid} ${ROW} py-1.5`}>{body}</button>
                            ) : (
                                <div className={`${grid} px-1.5 py-1.5 text-100 leading-100`}>{body}</div>
                            )}
                        </li>
                    );
                })}
                {shown.length === 0 && <li className={`px-1.5 py-2 ${NOTE}`}>{empty}</li>}
            </ul>
        </div>
    );
}

/** An amount with its change against the base under it, in the good or bad colour, as the plan and last year on Responsible. */
function WithChange({ amount, index, base }: { amount: string; index: number | null; base: number | null }) {
    return (
        <>
            {amount}
            {base !== null && <span className="text-[10px] leading-3"><Percent value={index} base={base} /></span>}
        </>
    );
}

// ---------------------------------------------------------------------------------------------
// The figures at the top

function StatStrip({ onOpen }: { onOpen: Open }) {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    const { period, filters } = useContoso();
    const { rows, instead } = useRows<ReachKpis>(distributorsReach.kpisQuery(period, filters), "h-14");
    if (instead) return instead;
    const k = rows[0];
    if (!k) return null;
    return (
        <div className="grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-card border border-border bg-card md:grid-cols-3 md:divide-y-0 xl:grid-cols-6">
            <Stat label={t.retailers} value={formatWhole(k.retailers, culture)} tip={t.tipRetailers} onOpen={() => onOpen({ kind: "moved" })}>
                {k.retailers !== null && <Percent value={k.retailers_index} base={k.retailers_prior} />}
            </Stat>
            <Stat label={t.newLost} value={`+${formatWhole(k.retailers_new ?? 0, culture)}`} tip={t.tipNew} onOpen={() => onOpen({ kind: "moved" })}>
                <span className="font-numeric font-semibold text-bad">−{formatWhole(k.retailers_lost ?? 0, culture)}</span>
            </Stat>
            <Stat label={t.productsPerRetailer} value={formatOneDecimal(k.products_per_retailer, culture)} tip={t.tipProductsPerRetailer}>
                {k.products_per_retailer !== null && <Percent value={k.products_per_retailer_index} base={k.products_per_retailer_prior} />}
            </Stat>
            <Stat label={t.salesPerRetailer} value={formatEuro(k.sales_per_retailer, culture)} tip={t.tipSalesPerRetailer}>
                {k.sales_per_retailer !== null && <Percent value={k.sales_per_retailer_index} base={k.sales_per_retailer_prior} />}
            </Stat>
            <Stat label={t.products} value={formatWhole(k.products, culture)} tip={t.tipProducts}>
                {k.products !== null && <Percent value={k.products_index} base={k.products_prior} />}
            </Stat>
            <Stat label={t.retailersPerProduct} value={formatWhole(k.retailers_per_product, culture)} tip={t.tipRetailersPerProduct}>
                <span className="text-muted-foreground">{formatPercent(k.retailers_per_product_share, culture)} {t.ofRetailers}</span>
            </Stat>
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// The retailers

/** The bands of one group of `retailer_band` as the parts of one bar, the first band the strongest. */
function bandSegments(rows: RetailerBand[], group: RetailerBandGroup, onOpen: Open): Segment[] {
    return rows.filter((r) => r.group === group).map((r, i) => ({
        key: r.sort,
        label: r.band,
        value: r.retailers ?? 0,
        color: shade("--color-this-year", STEPS[Math.min(i, STEPS.length - 1)]),
        onOpen: () => onOpen({ kind: "retailerBand", group, sort: r.sort, band: r.band }),
    }));
}

/**
 * The spread of the growth as one row for each band: the name, a bar to the left of a line in the middle for a fall in red
 * or to the right for a rise in green, as long as its retailers, the retailers and the change of their sales.
 */
function GrowthRows({ rows, onOpen }: { rows: RetailerBand[]; onOpen: Open }) {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    // The model orders the bands from the largest rise down to the largest fall, and the query keeps only bands with retailers,
    // so the sign of a band's change tells a rise from a fall; the rows run from the largest fall to the largest rise.
    const bands = rows.filter((r) => r.group === 2).reverse();
    if (bands.length === 0) return null;
    const falls = bands.filter((b) => (b.change ?? 0) < 0), rises = bands.filter((b) => (b.change ?? 0) >= 0);
    const count = (list: RetailerBand[]) => list.reduce((s, b) => s + (b.retailers ?? 0), 0);
    const euro = (list: RetailerBand[]) => list.reduce((s, b) => s + (b.change ?? 0), 0);
    const max = Math.max(1, ...bands.map((b) => b.retailers ?? 0));
    // The band farthest from the line the strongest: the first fall and the last rise.
    const color = (b: RetailerBand) => {
        const fall = falls.includes(b);
        const steps = fall ? falls.indexOf(b) : rises.length - 1 - rises.indexOf(b);
        return shade(fall ? "--color-bad" : "--color-good", STEPS[Math.min(steps, STEPS.length - 1)]);
    };
    const width = (b: RetailerBand) => `${((b.retailers ?? 0) / max) * 100}%`;
    return (
        <div className="flex flex-1 flex-col gap-2">
            <p className="font-numeric text-200 leading-200 font-semibold">
                <span className="text-bad">{t.falling(formatWhole(count(falls), culture), formatEuro(euro(falls), culture, true))}</span>
                <span className="text-muted-foreground"> · </span>
                <span className="text-good">{t.rising(formatWhole(count(rises), culture), `+${formatEuro(euro(rises), culture, true)}`)}</span>
            </p>
            <ul className="flex flex-1 flex-col justify-around">
                {bands.map((b) => {
                    const fall = falls.includes(b);
                    return (
                        <li key={b.sort}>
                            <button
                                type="button"
                                aria-haspopup="dialog"
                                onClick={() => onOpen({ kind: "retailerBand", group: 2, sort: b.sort, band: b.band })}
                                className="pointer-coarse:min-h-11 grid w-full grid-cols-[minmax(0,10rem)_minmax(0,1fr)_1px_minmax(0,1fr)_3rem_5.5rem] items-center gap-x-2 max-sm:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)_3rem_5.5rem] max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full rounded-md px-1.5 py-1.5 text-left text-200 leading-200 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                                <span className="truncate text-foreground" title={b.band}>{b.band}</span>
                                <span className="flex h-3 justify-end">{fall && <span className="h-full rounded-l-sm" style={{ width: width(b), background: color(b) }} />}</span>
                                <span className="h-5 bg-strong-border" aria-hidden="true" />
                                <span className="flex h-3">{!fall && <span className="h-full rounded-r-sm" style={{ width: width(b), background: color(b) }} />}</span>
                                <span className="text-right font-numeric font-semibold text-foreground">{formatWhole(b.retailers, culture)}</span>
                                <span className={`text-right font-numeric whitespace-nowrap ${fall ? "text-bad" : "text-good"}`}>{fall ? "" : "+"}{formatEuro(b.change, culture, true)}</span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/** Concentration: the retailers that make 80% of the sales on a bar, and the share of the sales of the largest retailers and products, a row each. */
function ConcentrationRows({ c }: { c: Concentration | undefined }) {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    if (!c || c.eighty_count === null) return <p className={NOTE}>{t.noRows}</p>;
    const line = t.eightyLine(formatPercent(c.eighty_share, culture), formatWhole(c.eighty_count, culture));
    const row = (label: string, share: number | null) => (
        <li key={label} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3.25rem] items-center gap-x-3 px-1.5 py-1.5 text-200 leading-200">
            <span className="truncate text-muted-foreground" title={label}>{label}</span>
            <ShareTrack share={share} />
            <span className="text-right font-numeric font-bold text-foreground">{formatPercent(share, culture)}</span>
        </li>
    );
    return (
        <div className="flex flex-1 flex-col gap-2">
            <div className="grid gap-1.5 px-1.5">
                <p className="text-200 leading-200 font-semibold text-foreground">{line}</p>
                <ShareTrack share={c.eighty_share} color="bg-good" />
            </div>
            <ul className="flex flex-1 flex-col justify-around">
                {row(t.top10Retailers, c.top10_retailers)}
                {row(t.top20Retailers, c.top20_retailers)}
                {row(t.top3Products, c.top3_products)}
                {row(t.top10Products, c.top10_products)}
            </ul>
            <p className={`px-1.5 ${NOTE}`}>{t.shareOfSales}</p>
        </div>
    );
}

function RetailersCard({ onOpen }: { onOpen: Open }) {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    const { period, filters } = useContoso();
    const bands = useRows<RetailerBand>(distributorsReach.retailerBandsQuery(period, filters), "h-28");
    const concentration = useRows<Concentration>(distributorsReach.concentrationQuery(period, filters), "h-28");
    const c = concentration.rows[0];
    // The takeaway: the largest band of the products bought, and the retailers that make 80% of the sales.
    const basket = bands.rows.filter((r) => r.group === 3);
    const total = basket.reduce((s, b) => s + (b.retailers ?? 0), 0);
    const largest = basket.reduce<RetailerBand | null>((top, b) => ((b.retailers ?? 0) > (top?.retailers ?? -1) ? b : top), null);
    const story = [
        largest && total > 0 ? t.basketStory(formatWhole(largest.retailers, culture), formatWhole(total, culture), largest.band) : null,
        c?.eighty_count ? t.eightyStory(formatWhole(c.eighty_count, culture)) : null,
    ].filter(Boolean).join("; ") || null;
    return (
        <Card title={t.retailersPart} story={story}>
            <div className={`${PARTS} lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)]`}>
                <Part title={t.frequency}>
                    {bands.instead ?? (
                        <>
                            <StackedBar label={t.monthsBought} segments={bandSegments(bands.rows, 1, onOpen)} />
                            <StackedBar label={t.productsBought} segments={bandSegments(bands.rows, 3, onOpen)} />
                            <p className={NOTE}>{t.frequencyHint}</p>
                        </>
                    )}
                </Part>
                <Part title={t.concentration}>{concentration.instead ?? <ConcentrationRows c={c} />}</Part>
                <Part title={t.growth}>{bands.instead ?? <GrowthRows rows={bands.rows} onOpen={onOpen} />}</Part>
            </div>
        </Card>
    );
}

// ---------------------------------------------------------------------------------------------
// The products

/** The retailers that bought in each month of this year beside last year's, as a thin strip of pairs of columns on one scale. */
function MonthsPart() {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    const { filters } = useContoso();
    const { rows, instead } = useRows<RetailerMonth>(distributorsReach.monthsQuery(filters), "h-20");
    const today = new Date();
    const year = today.getFullYear();
    // One scale for both years of every month, so the columns compare across the strip.
    const max = Math.max(1, ...rows.flatMap((m) => [m.retailers ?? 0, m.prior ?? 0]));
    const height = (v: number | null) => `${(Math.max(0, v ?? 0) / max) * 100}%`;
    return (
        <Part title={t.months}>
            <p className={`-mt-1 ${NOTE}`}>{t.monthsNote}</p>
            {instead ?? (
                <ol className="grid grid-cols-4 gap-x-1 gap-y-2 sm:grid-cols-6 lg:grid-cols-12">
                    {rows.map((m) => (
                        <li key={m.month} className="grid min-w-0 justify-items-center gap-0.5 text-center" title={`${formatMonth(new Date(year, m.month - 1, 1), culture)}: ${year} ${formatWhole(m.retailers, culture)} · ${year - 1} ${formatWhole(m.prior, culture)}`}>
                            <span className={NOTE}>
                                {formatMonth(new Date(year, m.month - 1, 1), culture)}
                                {m.month === today.getMonth() + 1 && <span className="block text-[10px] leading-3">{t.toDate}</span>}
                            </span>
                            <span className="flex h-6 items-end gap-0.5" aria-hidden="true">
                                <span className="w-2 rounded-t-sm bg-last-year" style={{ height: height(m.prior) }} />
                                <span className={`w-2 rounded-t-sm ${(m.index ?? 0) < 0 ? "bg-bad" : "bg-this-year"}`} style={{ height: height(m.retailers) }} />
                            </span>
                            <span className="font-numeric text-200 leading-200 font-bold text-emphasis-foreground">{formatWhole(m.retailers, culture)}</span>
                            <span className="flex flex-wrap items-baseline justify-center gap-x-1 text-[10px] leading-3 text-muted-foreground">
                                {formatWhole(m.prior, culture)}
                                {m.retailers !== null && <Percent value={m.index} base={m.prior} />}
                            </span>
                        </li>
                    ))}
                </ol>
            )}
        </Part>
    );
}

function ProductsCard({ onOpen }: { onOpen: Open }) {
    const { culture } = useViewer();
    const t = words(culture).reachPage;
    const { period, filters } = useContoso();
    const bands = useRows<ProductBand>(distributorsReach.productBandsQuery(period, filters), "h-14");
    // The takeaway: the reach band that holds the most products.
    const total = bands.rows.reduce((s, b) => s + (b.products ?? 0), 0);
    const largest = bands.rows.reduce<ProductBand | null>((top, b) => ((b.products ?? 0) > (top?.products ?? -1) ? b : top), null);
    return (
        <Card title={t.productsPart} story={largest && total > 0 ? t.reachStory(formatWhole(largest.products, culture), formatWhole(total, culture), largest.retailer_reach) : null}>
            <div className={`${PARTS} lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]`}>
                <MonthsPart />
                <Part title={t.reachBands}>
                    {bands.instead ?? (
                        <ul className="flex flex-1 flex-col justify-around">
                            {bands.rows.map((b) => (
                                <li key={b.sort}>
                                    <button
                                        type="button"
                                        aria-haspopup="dialog"
                                        onClick={() => onOpen({ kind: "productBand", sort: b.sort, band: b.retailer_reach })}
                                        title={`${b.retailer_reach}: ${formatWhole(b.products, culture)}`}
                                        className="pointer-coarse:min-h-11 grid w-full grid-cols-[minmax(0,12rem)_minmax(0,1fr)_2.5rem] items-center gap-x-3 rounded-md px-1.5 py-1.5 text-left text-200 leading-200 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                    >
                                        <span className="truncate text-foreground">{b.retailer_reach}</span>
                                        <ShareTrack share={total > 0 ? (b.products ?? 0) / total : null} />
                                        <span className="text-right font-numeric font-bold text-foreground">{formatWhole(b.products, culture)}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </Part>
            </div>
        </Card>
    );
}

// ---------------------------------------------------------------------------------------------
// Sales

/** The columns of Sales: below 768px the name, this year and the plan or last year; from 768px every column. */
const PRODUCT_SALES_GRID = "grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full md:grid-cols-[minmax(0,1fr)_5.5rem_6rem_6.5rem_6.5rem_6.5rem]";
const RETAILER_SALES_GRID = "grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full md:grid-cols-[minmax(0,1fr)_5.5rem_6rem_6.5rem_6.5rem]";

/** The name of a row of Sales with the nested bars of this year, the plan and last year under it, as on Responsible. */
function NameWithBars({ name, f, max, withPlan }: { name: string; f: { sales: number | null; prior: number | null; plan?: number | null }; max: number; withPlan: boolean }) {
    return (
        <span className="grid min-w-0 gap-1">
            <span className="truncate font-semibold text-foreground" title={name}>{name}</span>
            <span className="block w-full max-w-64"><Bars f={f} max={max} withPlan={withPlan} /></span>
        </span>
    );
}

/** A count of this year in bold, and under it in small text last year's count with the change against it, as on Responsible. */
function NowAndBefore({ now, before, index }: { now: number | null; before: number | null; index: number | null }) {
    const { culture } = useViewer();
    return (
        <>
            <span className="font-semibold">{formatWhole(now, culture)}</span>
            <span className="flex items-baseline justify-end gap-1 text-[10px] leading-3 text-muted-foreground">
                {formatWhole(before, culture)}
                <Percent value={index} base={before} />
            </span>
        </>
    );
}

function ProductSales({ rows, known, search, onOpen }: { rows: Named[]; known: number | null; search: string; onOpen: Open }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const year = new Date().getFullYear();
    const shown = rows.filter((r) => ((r.sales ?? 0) > 0 || (r.prior ?? 0) > 0 || (r.plan ?? 0) > 0) && matches(r.name, search));
    const max = Math.max(1, ...shown.flatMap((r) => [r.sales ?? 0, r.prior ?? 0, r.plan ?? 0]));
    const euro = (v: number | null) => formatEuro(v, culture);
    const columns: Column<Named>[] = [
        { id: "name", head: w.itemColumn, value: (r) => r.name, show: (r) => <NameWithBars name={r.name} f={r} max={max} withPlan /> },
        { id: "retailers", head: t.distribution, tip: t.tipDistribution, hide: true, value: (r) => r.retailers, show: (r) => <NowAndBefore now={r.retailers} before={r.retailers_prior} index={r.retailers_index} /> },
        { id: "coverage", head: t.coverageOf(formatWhole(known, culture)), tip: t.tipCoverage, hide: true, value: (r) => r.coverage, show: (r) => formatPercent(r.coverage, culture) },
        { id: "sales", head: String(year), dot: "this", value: (r) => r.sales, show: (r) => <span className="font-semibold">{euro(r.sales)}</span> },
        { id: "plan", head: w.plan, dot: "plan", value: (r) => r.plan, show: (r) => <WithChange amount={euro(r.plan)} index={r.plan_index} base={r.sales !== null ? r.plan : null} /> },
        { id: "prior", head: String(year - 1), dot: "last", hide: true, value: (r) => r.prior, show: (r) => <WithChange amount={euro(r.prior)} index={r.prior_index} base={r.sales !== null ? r.prior : null} /> },
    ];
    return (
        <SortTable
            rows={shown}
            grid={PRODUCT_SALES_GRID}
            columns={columns}
            first={{ key: "sales", descending: true }}
            keyOf={(r) => r.item_no}
            onRow={(r) => onOpen({ kind: "product", product: r, name: r.name, view: "bought" })}
            tip={(r) => r.description ?? r.name}
            empty={w.filterNothing}
        />
    );
}

function RetailerSalesTable({ known, search }: { known: number | null; search: string }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const { period, filters } = useContoso();
    const { rows, instead } = useRows<RetailerSales>(distributorsReach.retailerSalesQuery(period, filters), "h-72");
    if (instead) return instead;
    const year = new Date().getFullYear();
    const name = (r: RetailerSales) => r.name ?? w.distributorsPage.noRetailerName;
    const shown = rows.filter((r) => matches(name(r), search));
    const max = Math.max(1, ...shown.flatMap((r) => [r.sales ?? 0, r.prior ?? 0]));
    const euro = (v: number | null) => formatEuro(v, culture);
    const columns: Column<RetailerSales>[] = [
        { id: "name", head: w.colRetailers, value: name, show: (r) => <NameWithBars name={name(r)} f={r} max={max} withPlan={false} /> },
        { id: "products", head: t.products, tip: t.tipProductsBought, hide: true, value: (r) => r.products, show: (r) => <NowAndBefore now={r.products} before={r.products_prior} index={r.products_index} /> },
        { id: "coverage", head: t.coverageOf(formatWhole(known, culture)), tip: t.tipProductsCoverage, hide: true, value: (r) => r.coverage, show: (r) => formatPercent(r.coverage, culture) },
        { id: "sales", head: String(year), dot: "this", value: (r) => r.sales, show: (r) => <span className="font-semibold">{euro(r.sales)}</span> },
        { id: "prior", head: String(year - 1), dot: "last", value: (r) => r.prior, show: (r) => <WithChange amount={euro(r.prior)} index={r.prior_index} base={r.sales !== null ? r.prior : null} /> },
    ];
    return (
        <SortTable
            rows={shown}
            grid={RETAILER_SALES_GRID}
            columns={columns}
            first={{ key: "sales", descending: true }}
            keyOf={(r) => r.outlet_key}
            tip={name}
            empty={w.filterNothing}
        />
    );
}

/** Sales: the products or the retailers, with their reach, coverage and sales against the plan and last year, under a search. */
function SalesCard({ products, onOpen }: { products: Products; onOpen: Open }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const { period, filters } = useContoso();
    const kpis = useRows<ReachKpis>(distributorsReach.kpisQuery(period, filters), "h-72");
    const [view, setView] = useState<"products" | "retailers">("products");
    const [search, setSearch] = useState("");
    const k = kpis.rows[0];
    return (
        <section className={CARD} aria-label={t.sales}>
            <div className="flex flex-wrap items-center gap-2">
                <div className="mr-auto">
                    <h2 className={CARD_TITLE}>{t.sales}</h2>
                    <p className={NOTE}>{view === "products" ? t.salesNoteProducts : t.salesNoteRetailers}</p>
                </div>
                <Switch label={t.sales} value={view} onChange={(v) => { setView(v); setSearch(""); }} options={[{ id: "products", label: t.productsPart }, { id: "retailers", label: t.retailersPart }]} />
                <SearchBox label={view === "products" ? t.searchProduct : t.searchRetailer} value={search} onChange={setSearch} />
            </div>
            {view === "retailers"
                ? <RetailerSalesTable known={k?.products_known ?? null} search={search} />
                : products.instead ?? kpis.instead ?? <ProductSales rows={products.rows} known={k?.retailers_known ?? null} search={search} onOpen={onOpen} />}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The lists of the products

const LIST_GRID = "grid grid-cols-[minmax(0,1fr)_6rem_6rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";

/** The three lists of products that the model marks, under three tabs and a search, the open list scrolling inside the card. */
function ProductLists({ products, onOpen }: { products: Products; onOpen: Open }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const [list, setList] = useState<ListKind>("more");
    const [search, setSearch] = useState("");
    const rows = products.rows;
    const lists: Record<ListKind, Named[]> = {
        more: rows.filter((p) => (p.more ?? 0) > 0),
        new: rows.filter((p) => (p.new ?? 0) > 0),
        stopped: rows.filter((p) => (p.lost ?? 0) > 0),
    };
    const tab: Record<ListKind, string> = { more: t.moreTab, new: t.newTab, stopped: t.stoppedTab };
    const title: Record<ListKind, string> = { more: t.more, new: t.newProducts, stopped: t.stopped };
    const note: Record<ListKind, string> = { more: t.moreNote, new: t.newProductsNote, stopped: t.stoppedNote };
    const name: Column<Named> = { id: "name", head: w.itemColumn, value: (p) => p.name, show: (p) => <span className="truncate font-semibold" title={p.description ?? p.name}>{p.name}</span> };
    const reach: Column<Named> = { id: "reach", head: t.reach, value: (p) => p.reach, show: (p) => formatPercent(p.reach, culture) };
    const retailers: Column<Named> = { id: "retailers", head: t.retailers, value: (p) => p.retailers, show: (p) => formatWhole(p.retailers ?? 0, culture) };
    const columns: Record<ListKind, { columns: Column<Named>[]; first: string }> = {
        more: { columns: [name, { ...reach, head: t.retailerShare }, { id: "per", head: t.perRetailer, value: (p) => p.sales_per_retailer, show: (p) => formatEuro(p.sales_per_retailer, culture) }], first: "per" },
        new: { columns: [name, retailers, reach], first: "retailers" },
        stopped: { columns: [name, { id: "lost", head: t.stoppedCount, value: (p) => p.lost, show: (p) => <span className="font-semibold text-bad">−{formatWhole(p.lost, culture)}</span> }, retailers], first: "lost" },
    };
    return (
        <section className={CARD} aria-label={title[list]}>
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border">
                <div className="-mb-px flex min-w-0 gap-1 overflow-x-auto" role="tablist">
                    {(Object.keys(lists) as ListKind[]).map((id) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={id === list}
                            title={title[id]}
                            onClick={() => setList(id)}
                            className={`pointer-coarse:min-h-11 shrink-0 border-b-2 px-1.5 pb-1.5 text-200 leading-200 font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring ${id === list ? "border-signal text-emphasis-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                        >
                            {tab[id]} <span className="font-numeric font-normal text-muted-foreground">{formatWhole(lists[id].length, culture)}</span>
                        </button>
                    ))}
                </div>
                <div className="mb-1.5"><SearchBox label={t.searchProduct} value={search} onChange={setSearch} /></div>
            </div>
            <p className={`-mt-1 ${NOTE}`}>{note[list]}</p>
            {products.instead ?? (
                <SortTable
                    key={list}
                    rows={lists[list].filter((p) => matches(p.name, search))}
                    grid={LIST_GRID}
                    columns={columns[list].columns}
                    first={{ key: columns[list].first, descending: true }}
                    keyOf={(p) => p.item_no}
                    onRow={(p) => onOpen({ kind: "product", product: p, name: p.name, view: list === "stopped" ? "stopped" : "bought" })}
                    empty={lists[list].length === 0 ? t.noRows : w.filterNothing}
                />
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The side panels

/** The columns of a list of a side panel: the name, a figure and the sales. */
const PANEL_GRID = "grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2.5";
const PANEL_GRID_ONE = "grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-2.5";
/** From a tablet up a list fills the height of its side panel, less where figures stand above it. */
const PANEL_HEIGHT = "md:max-h-[max(20rem,calc(100dvh-9rem))]";
const PANEL_HEIGHT_FIGURES = "md:max-h-[max(20rem,calc(100dvh-16.5rem))]";

interface PanelColumn<T> {
    head: string;
    value: (row: T) => number | null;
    show: (row: T) => ReactNode;
}

/** A searchable list in a side panel: the full name and one or two figures, in the order the query gives until a head is tapped. */
function PanelList<T>({ rows, head, name, columns, search, keyOf, height = PANEL_HEIGHT }: { rows: T[]; head: string; name: (r: T) => string; columns: PanelColumn<T>[]; search: string; keyOf: (r: T) => string; height?: string }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [sort, setSort] = useState<Sort<string> | null>(null);
    const filtered = rows.filter((r) => matches(name(r), search));
    const shown = sort === null ? filtered : ordered(filtered, sort, (r, key) => (key === "name" ? name(r) : columns[Number(key)].value(r)), culture);
    const current = sort ?? { key: "", descending: true };
    const grid = columns.length === 1 ? PANEL_GRID_ONE : PANEL_GRID;
    return (
        <div className={`${LIST_BOX} ${height}`} tabIndex={0}>
            <div className={`${grid} ${LIST_HEAD}`}>
                <SortHead id="name" label={`${head} (${formatWhole(shown.length, culture)})`} sort={current} onSort={setSort} />
                {columns.map((c, i) => <SortHead key={i} id={String(i)} label={c.head} sort={current} onSort={setSort} end />)}
            </div>
            <ul>
                {shown.map((r) => (
                    <li key={keyOf(r)} className={`${grid} border-b border-border px-3 py-1.5 text-100 leading-100 last:border-b-0`}>
                        <span className="font-semibold break-words text-foreground">{name(r)}</span>
                        {columns.map((c, i) => <span key={i} className="text-right font-numeric text-foreground">{c.show(r)}</span>)}
                    </li>
                ))}
                {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{w.filterNothing}</li>}
            </ul>
        </div>
    );
}

/** The two columns of the sales of a retailer in a side panel: this year and the same days last year. */
function yearColumns<T extends { sales: number | null; prior: number | null }>(culture: string): [PanelColumn<T>, PanelColumn<T>] {
    const year = new Date().getFullYear();
    return [
        { head: String(year), value: (r) => r.sales, show: (r) => formatEuro(r.sales, culture) },
        { head: String(year - 1), value: (r) => r.prior, show: (r) => formatEuro(r.prior, culture) },
    ];
}

/** The retailers won with their sales of this year, or the ones lost with their sales of last year. */
function MovedPanel({ period, filters }: { period: Period; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const [view, setView] = useState<"won" | "lost">("won");
    const [search, setSearch] = useState("");
    const { rows, instead } = useRows<MovedRetailer>(distributorsReach.movedRetailersQuery(period, filters), "h-72");
    if (instead) return instead;
    const won = rows.filter((r) => (r.won ?? 0) > 0), lost = rows.filter((r) => (r.lost ?? 0) > 0);
    return (
        <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <Switch label={t.moved} value={view} onChange={setView} options={[{ id: "won", label: t.won, count: formatWhole(won.length, culture) }, { id: "lost", label: t.lost, count: formatWhole(lost.length, culture) }]} />
                <SearchBox label={t.searchRetailer} value={search} onChange={setSearch} />
            </div>
            <PanelList
                key={view}
                rows={view === "won" ? won : lost}
                head={w.colRetailers}
                name={(r) => r.name ?? w.distributorsPage.noRetailerName}
                columns={[yearColumns<MovedRetailer>(culture)[view === "won" ? 0 : 1]]}
                search={search}
                keyOf={(r) => r.outlet_key}
            />
        </div>
    );
}

function BandRetailersPanel({ period, filters, group, sort }: { period: Period; filters: Filters; group: RetailerBandGroup; sort: number }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const [search, setSearch] = useState("");
    const { rows, instead } = useRows<BandRetailer>(distributorsReach.bandRetailersQuery(period, filters, group, sort), "h-72");
    if (instead) return instead;
    const metric = (v: number | null) => (group === 1 ? formatPercent(v, culture) : group === 2 ? <span className={`font-semibold ${!v ? "" : v < 0 ? "text-bad" : "text-good"}`}>{formatChange(v, culture)}</span> : formatWhole(v, culture));
    return (
        <div className="grid gap-2">
            <SearchBox label={t.searchRetailer} value={search} onChange={setSearch} />
            <PanelList
                rows={rows}
                head={w.colRetailers}
                name={(r) => r.name ?? w.distributorsPage.noRetailerName}
                columns={[
                    { head: t.metric[group], value: (r) => r.metric, show: (r) => metric(r.metric) },
                    { head: String(new Date().getFullYear()), value: (r) => r.sales, show: (r) => formatEuro(r.sales, culture) },
                ]}
                search={search}
                keyOf={(r) => r.outlet_key}
            />
        </div>
    );
}

function BandProductsPanel({ period, filters, sort }: { period: Period; filters: Filters; sort: number }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const [search, setSearch] = useState("");
    const { rows, instead } = useRows<BandProduct>(distributorsReach.bandProductsQuery(period, filters, sort), "h-72");
    if (instead) return instead;
    const names = shortItemNames(rows.map((r) => r.description ?? w.filterBlank));
    return (
        <div className="grid gap-2">
            <SearchBox label={t.searchProduct} value={search} onChange={setSearch} />
            <PanelList
                rows={rows.map((r, i) => ({ ...r, name: names[i] }))}
                head={w.itemColumn}
                name={(r) => r.name}
                columns={[
                    { head: t.reach, value: (r) => r.reach, show: (r) => formatPercent(r.reach, culture) },
                    { head: String(new Date().getFullYear()), value: (r) => r.sales, show: (r) => formatEuro(r.sales, culture) },
                ]}
                search={search}
                keyOf={(r) => r.item_no}
            />
        </div>
    );
}

function ProductPanel({ period, filters, product, first }: { period: Period; filters: Filters; product: ReachProduct; first: "bought" | "stopped" }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const [view, setView] = useState(first);
    const [search, setSearch] = useState("");
    const { rows, instead } = useRows<ProductRetailer>(distributorsReach.productRetailersQuery(period, filters, product.item_no), "h-72");
    const bought = rows.filter((r) => r.sales !== null), stopped = rows.filter((r) => (r.lost ?? 0) > 0);
    return (
        <>
            <div className="grid grid-cols-2 gap-2.5">
                <Figure label={t.retailers} value={formatWhole(product.retailers, culture)} note={`${formatPercent(product.reach, culture)} ${t.ofRetailers}`} />
                <Figure label={t.salesPerRetailer} value={formatEuro(product.sales_per_retailer, culture)} note={formatEuro(product.sales, culture)} end />
            </div>
            <Block title={w.colRetailers}>
                {instead ?? (
                    <div className="grid gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <Switch label={w.colRetailers} value={view} onChange={setView} options={[{ id: "bought", label: t.bought, count: formatWhole(bought.length, culture) }, { id: "stopped", label: t.stoppedView, count: formatWhole(stopped.length, culture) }]} />
                            <SearchBox label={t.searchRetailer} value={search} onChange={setSearch} />
                        </div>
                        <PanelList
                            key={view}
                            rows={view === "bought" ? bought : stopped}
                            head={w.colRetailers}
                            name={(r) => r.name ?? w.distributorsPage.noRetailerName}
                            columns={yearColumns<ProductRetailer>(culture)}
                            search={search}
                            keyOf={(r) => r.outlet_key}
                            height={PANEL_HEIGHT_FIGURES}
                        />
                    </div>
                )}
            </Block>
        </>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Distributors → Reach: how widely the retailers buy and how widely the products sell, from the sell-out, in value:
 * the figures, one card of the retailers and one of the products, each led by a sentence from its own figures, the
 * sales of the products and of the retailers, and the lists of the products that the model marks.
 */
export function ReachPage() {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.reachPage;
    const { period, filters, setPeriod } = useContoso();
    const [panel, setPanel] = useState<Panel | null>(null);
    const products = useRows<ReachProduct>(distributorsReach.productsQuery(period, filters), "h-64");
    const names = shortItemNames(products.rows.map((r) => r.description ?? w.filterBlank));
    const named: Products = { rows: products.rows.map((r, i) => ({ ...r, name: names[i] })), instead: products.instead };
    const title = panel === null ? "" : panel.kind === "moved" ? t.moved : panel.kind === "product" ? panel.name : panel.band;

    return (
        <div className="flex flex-col gap-3">
            <PeriodBar period={period} onChange={setPeriod} />
            <StatStrip onOpen={setPanel} />
            <RetailersCard onOpen={setPanel} />
            <ProductsCard onOpen={setPanel} />
            <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <SalesCard products={named} onOpen={setPanel} />
                <ProductLists products={named} onOpen={setPanel} />
            </div>
            <SidePanel open={panel !== null} title={title} subtitle={`${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`} onClose={() => setPanel(null)}>
                {panel?.kind === "moved" && <MovedPanel period={period} filters={filters} />}
                {panel?.kind === "retailerBand" && <BandRetailersPanel key={`${panel.group} ${panel.sort}`} period={period} filters={filters} group={panel.group} sort={panel.sort} />}
                {panel?.kind === "productBand" && <BandProductsPanel key={panel.sort} period={period} filters={filters} sort={panel.sort} />}
                {panel?.kind === "product" && <ProductPanel key={`${panel.product.item_no} ${panel.view}`} period={period} filters={filters} product={panel.product} first={panel.view} />}
            </SidePanel>
        </div>
    );
}
