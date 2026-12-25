import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Info, X } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useWidth } from "@/hooks/use-width";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatMonth, formatPrice, formatWhole, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, contosoItemDetails } from "@/queries";
import type { ItemPrice, ItemPriceMonth, ItemStock } from "@/queries/contoso/item-details";
import type { Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";
import { Dot, Tag } from "./parts";

/** How long the panel takes to slide out, so its content stays until it is out of sight, as in `figure-panel.tsx`. */
const EXIT_MS = 320;

/** A block of the panel: a small head in capitals over its lines. */
function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
    return (
        <section className="grid gap-2.5 border-t border-border pt-4">
            <h3 className="text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {title}
                {note && <span className="font-normal normal-case tracking-normal"> · {note}</span>}
            </h3>
            {children}
        </section>
    );
}

/**
 * A price over the chart: the marker of its line before its name, dotted for the hover that says
 * what it means, and the value under it, with the change against the same days last year.
 */
function Price({ label, note, value, marker, change, base, hint }: {
    label: string;
    note: string;
    value: string;
    marker: ReactNode;
    change?: number | null;
    base?: number | null;
    hint?: string;
}) {
    const title = hint ? `${note}\n${hint}` : note;
    return (
        <div className="grid min-w-0 content-start gap-1" title={title}>
            <span className="flex min-w-0 items-center gap-1.5">
                {marker}
                <span className="cursor-help truncate text-100 leading-100 text-muted-foreground underline decoration-dotted underline-offset-4">{label}</span>
            </span>
            <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-numeric text-400 leading-400 font-bold text-emphasis-foreground">{value}</span>
                {change !== undefined && <Tag value={change} base={base} label={hint ?? ""} />}
            </span>
        </div>
    );
}

/** The markers of the two lines of the chart: a dot for the net price, a dash for the list price. */
const NET_MARKER = <span className="size-2 shrink-0 rounded-full bg-this-year" aria-hidden="true" />;
const LIST_MARKER = <span className="w-3 shrink-0 border-t-2 border-dashed border-muted-foreground" aria-hidden="true" />;

/** The 12 months up to this one, as the model keys them, such as 202612, the oldest first. */
function lastTwelveMonths(today: Date): number[] {
    return Array.from({ length: 12 }, (_, i) => {
        const d = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
        return d.getFullYear() * 100 + d.getMonth() + 1;
    });
}

/** The first day of the month of a key such as 202612. */
function monthDate(key: number): Date {
    return new Date(Math.floor(key / 100), (key % 100) - 1, 1);
}

/** The height of the price chart, and the room around its plot for the scale and the months. */
const CHART_H = 140;
const CHART_LEFT = 50;
const CHART_RIGHT = 8;
const CHART_TOP = 8;
const CHART_BOTTOM = 20;

/** The runs of months in a row with a value: a month without one breaks the line. */
function runsOf(values: (number | null)[]): number[][] {
    const runs: number[][] = [];
    values.forEach((v, i) => {
        if (v === null) return;
        if (i > 0 && values[i - 1] !== null) runs[runs.length - 1].push(i);
        else runs.push([i]);
    });
    return runs;
}

/**
 * The net price and the list price of the item by month over the 12 months up to today, under the
 * two prices, whose markers name its lines: the net price as a dark line with a dot on each month and a larger one on the last, the list price as a
 * grey dashed line, and a light band between them. Three gridlines carry the euro on the left, the
 * scale holding both lines with room above and below; every other month stands under it. A month
 * without sales breaks both lines. A pointer or a tap on a month, or the arrow keys once the chart
 * has the focus, mark the month and show both prices in a card beside it.
 */
function PriceChart({ months }: { months: ItemPriceMonth[] }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [ref, width] = useWidth();
    const [at, setAt] = useState<number | null>(null);

    const keys = lastTwelveMonths(new Date());
    const byKey = new Map(months.map((m) => [m.year_month_key, m]));
    const net = keys.map((k) => byKey.get(k)?.net_price ?? null);
    const list = keys.map((k) => byKey.get(k)?.list_price ?? null);
    const known = [...net, ...list].filter((v): v is number => v !== null);
    if (net.filter((v) => v !== null).length < 2) return null;

    const label = (k: number) => `${formatMonth(monthDate(k), culture)} ${Math.floor(k / 100)}`;
    const min = Math.min(...known);
    const max = Math.max(...known);
    const room = max > min ? (max - min) * 0.15 : Math.max(max * 0.05, 0.01);
    const low = min - room;
    const high = max + room;
    const plotW = Math.max(0, width - CHART_LEFT - CHART_RIGHT);
    const plotH = CHART_H - CHART_TOP - CHART_BOTTOM;
    const x = (i: number) => CHART_LEFT + (i / (keys.length - 1)) * plotW;
    const y = (v: number) => CHART_TOP + (1 - (v - low) / (high - low)) * plotH;
    const line = (values: (number | null)[]) =>
        runsOf(values).map((run) => run.map((i, j) => `${j ? "L" : "M"}${x(i).toFixed(1)},${y(values[i] as number).toFixed(1)}`).join("")).join("");
    // The band between the lines, for each run of months with both prices
    const both = keys.map((_, i) => (net[i] !== null && list[i] !== null ? 1 : null));
    const band = runsOf(both)
        .filter((run) => run.length > 1)
        .map((run) => {
            const top = run.map((i) => `${x(i).toFixed(1)},${y(list[i] as number).toFixed(1)}`);
            const bottom = [...run].reverse().map((i) => `${x(i).toFixed(1)},${y(net[i] as number).toFixed(1)}`);
            return `M${top.join("L")}L${bottom.join("L")}Z`;
        })
        .join("");
    const ticks = [high - room, (low + high) / 2, low + room];
    const last = net.reduce<number>((found, v, i) => (v === null ? found : i), -1);

    const monthAt = (clientX: number, element: Element) => {
        const left = element.getBoundingClientRect().left;
        const i = Math.round(((clientX - left - CHART_LEFT) / plotW) * (keys.length - 1));
        return Math.min(keys.length - 1, Math.max(0, i));
    };
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt((i) => Math.min(keys.length - 1, Math.max(0, (i ?? last) + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const summary = keys.map((k, i) => `${label(k)}: ${w.netPrice} ${formatPrice(net[i], culture)}, ${w.listPrice} ${formatPrice(list[i], culture)}`).join("; ");

    return (
        <div className="grid gap-2">
            <div
                ref={ref}
                tabIndex={0}
                role="img"
                aria-label={summary}
                onPointerMove={(e) => setAt(monthAt(e.clientX, e.currentTarget))}
                onPointerDown={(e) => setAt(monthAt(e.clientX, e.currentTarget))}
                onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
                onFocus={() => setAt((i) => i ?? last)}
                onBlur={() => setAt(null)}
                onKeyDown={onKey}
                className="relative touch-pan-y rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ height: CHART_H }}
            >
                {width > 0 && (
                    <svg width={width} height={CHART_H} className="block overflow-visible" aria-hidden="true">
                        {ticks.map((t) => (
                            <g key={t}>
                                <line x1={CHART_LEFT} x2={width - CHART_RIGHT} y1={y(t)} y2={y(t)} stroke="var(--color-border)" strokeWidth={1} />
                                <text x={CHART_LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground font-numeric text-[10px]">{formatPrice(t, culture)}</text>
                            </g>
                        ))}
                        {keys.map((k, i) => (i % 2 === (keys.length - 1) % 2 ? (
                            <text key={k} x={x(i)} y={CHART_H - 4} textAnchor={i === keys.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[10px]">{formatMonth(monthDate(k), culture)}</text>
                        ) : null))}
                        <path d={band} fill="var(--color-this-year)" fillOpacity={0.08} />
                        <path d={line(list)} fill="none" stroke="var(--color-muted-foreground)" strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />
                        <path d={line(net)} fill="none" stroke="var(--color-this-year)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                        {net.map((v, i) => (v === null ? null : (
                            <circle key={i} cx={x(i)} cy={y(v)} r={i === last ? 4 : 2} fill="var(--color-this-year)" />
                        )))}
                        {at !== null && (
                            <g>
                                <line x1={x(at)} x2={x(at)} y1={CHART_TOP} y2={CHART_TOP + plotH} stroke="var(--color-strong-border)" strokeWidth={1} />
                                {list[at] !== null && <circle cx={x(at)} cy={y(list[at] as number)} r={4} fill="var(--color-card)" stroke="var(--color-muted-foreground)" strokeWidth={2} />}
                                {net[at] !== null && <circle cx={x(at)} cy={y(net[at] as number)} r={4.5} fill="var(--color-card)" stroke="var(--color-this-year)" strokeWidth={2.5} />}
                            </g>
                        )}
                    </svg>
                )}
                {at !== null && width > 0 && (
                    <div
                        className="pointer-events-none absolute top-0 z-10 grid min-w-[9.5rem] gap-1 rounded-lg border border-border bg-card px-3 py-2 shadow-lg"
                        style={x(at) > width / 2 ? { right: width - x(at) + 10 } : { left: x(at) + 10 }}
                        aria-hidden="true"
                    >
                        <span className="text-100 leading-100 font-semibold text-emphasis-foreground">{label(keys[at])}</span>
                        <span className="flex items-center justify-between gap-3 text-100 leading-100 text-foreground">
                            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-this-year" />{w.netPrice}</span>
                            <span className="font-numeric font-semibold">{formatPrice(net[at], culture)}</span>
                        </span>
                        <span className="flex items-center justify-between gap-3 text-100 leading-100 text-foreground">
                            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 border-t-2 border-dashed border-muted-foreground" />{w.listPrice}</span>
                            <span className="font-numeric font-semibold">{formatPrice(list[at], culture)}</span>
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
}

/** The grid of the lines of the stock: the place, the quantity, the days of cover. */
const STOCK_GRID = "grid grid-cols-[minmax(0,1fr)_5rem_6rem] items-baseline gap-x-3";

/**
 * The stock today: the total of the central store and the distributors with its days of cover, a bar
 * split between the two, a line for each with its quantity and days of cover, and the production
 * stores apart, in grey, as the model leaves them out of the total.
 */
function Stock({ stock }: { stock: ItemStock }) {
    const { culture } = useViewer();
    const w = words(culture);
    const whole = (v: number | null) => formatWhole(v, culture);
    const days = (v: number | null) => (v === null ? "–" : `${whole(v)} ${w.days}`);
    const central = Math.max(0, stock.central ?? 0);
    const distributors = Math.max(0, stock.distributors ?? 0);
    const sum = central + distributors;
    const short = stock.balance_color === "bad" && stock.balance !== null;

    return (
        <>
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-200 leading-200 text-foreground">
                    {w.stockTotal} <span className="font-numeric text-400 leading-400 font-bold text-emphasis-foreground">{whole(stock.total)}</span>
                </span>
                {stock.total_days !== null && (
                    <span className="font-numeric text-200 leading-200 text-muted-foreground" title={w.coverHint}>
                        {w.covers} <span className="font-semibold text-foreground">{days(stock.total_days)}</span>
                    </span>
                )}
            </div>
            <span className="flex h-2.5 overflow-hidden rounded-full bg-accent" aria-hidden="true">
                {sum > 0 && <span className="h-full bg-this-year" style={{ width: `${(central / sum) * 100}%` }} />}
                {sum > 0 && <span className="h-full bg-last-year" style={{ width: `${(distributors / sum) * 100}%` }} />}
            </span>
            <div className="grid gap-1.5">
                <div className={`${STOCK_GRID} text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground`}>
                    <span />
                    <span className="text-right">{w.packs}</span>
                    <span className="text-right" title={w.coverHint}>{w.cover}</span>
                </div>
                <div className={STOCK_GRID}>
                    <span className="flex min-w-0 items-center gap-2 text-200 leading-200 text-foreground"><Dot series="this" /><span className="truncate">{w.centralStore}</span></span>
                    <span className="text-right font-numeric text-200 leading-200 font-semibold text-emphasis-foreground">{whole(stock.central)}</span>
                    <span className="text-right font-numeric text-200 leading-200 text-foreground" title={w.coverHint}>{days(stock.central_days)}</span>
                </div>
                <div className={STOCK_GRID}>
                    <span className="flex min-w-0 items-center gap-2 text-200 leading-200 text-foreground"><Dot series="last" /><span className="truncate">{w.atDistributors}</span></span>
                    <span className="text-right font-numeric text-200 leading-200 font-semibold text-emphasis-foreground">{whole(stock.distributors)}</span>
                    <span className="text-right font-numeric text-200 leading-200 text-foreground" title={w.coverHint}>{days(stock.distributor_days)}</span>
                </div>
                <div className={`${STOCK_GRID} border-t border-border pt-1.5 text-muted-foreground`}>
                    <span className="truncate pl-4 text-200 leading-200">{w.productionStore}</span>
                    <span className="text-right font-numeric text-200 leading-200">{whole(stock.production)}</span>
                    <span className="text-right text-100 leading-100">{w.notInTotal}</span>
                </div>
            </div>
            {short && (
                <p className="flex items-center gap-1.5 text-200 leading-200 font-semibold text-bad">
                    <Info className="size-4 shrink-0" aria-hidden="true" />
                    {whole(Math.abs(stock.balance ?? 0))} {w.shortByYearEnd}
                </p>
            )}
        </>
    );
}

/**
 * The side panel of an item of Contoso → Items, opened by the info button of its row: the net
 * price and the list price in the period, each with what it means on hover, the net price and the list price
 * by month over the last 12 months as a chart (`PriceChart`), the stock today (`Stock`) with the days of cover, and a warning when the model counts the item short
 * by the end of the year. Each price says under it what it means. Every
 * value is a measure of the model (`item-details.ts`). A side panel from a tablet up, a sheet from
 * the bottom on a phone, as `figure-panel.tsx`; it closes on the cross, on Escape or on a tap
 * outside it. Its queries run only while it is open.
 */
export function ItemPanel({ item, period, filters, onClose }: {
    item: string | null;
    period: Period;
    filters: Filters;
    onClose: () => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const ref = useRef<HTMLDialogElement>(null);

    // The item stays while the panel slides out, so the panel does not empty on its way out
    const [shown, setShown] = useState<string | null>(item);
    if (item && item !== shown) setShown(item);
    useEffect(() => {
        if (item) return;
        const timer = setTimeout(() => setShown(null), EXIT_MS);
        return () => clearTimeout(timer);
    }, [item]);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (item && !dialog.open) dialog.showModal();
        if (!item && dialog.open) dialog.close();
    }, [item]);

    // An empty query runs nothing: the panel reads only while it is shown
    const priceResult = useSemanticModelQuery({ connection, query: shown ? contosoItemDetails.priceQuery(period, shown, filters) : "" });
    const stockResult = useSemanticModelQuery({ connection, query: shown ? contosoItemDetails.stockQuery(shown) : "" });
    const monthsResult = useSemanticModelQuery({ connection, query: shown ? contosoItemDetails.priceMonthsQuery(shown, filters) : "" });
    const price = rowsOf<ItemPrice>(priceResult.data)[0];
    const months = monthsResult.data && monthsResult.data.status !== "error" ? rowsOf<ItemPriceMonth>(monthsResult.data) : null;
    const stock = rowsOf<ItemStock>(stockResult.data)[0];
    const lastYear = `${new Date().getFullYear() - 1}`;

    const loading = <div className="h-16 animate-pulse rounded-md bg-hover" aria-busy="true" />;
    const failed = (message: string) => <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={message} /></p>;

    return (
        <dialog
            ref={ref}
            aria-label={shown ?? w.itemDetails}
            onClose={onClose}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className={[
                "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-2xl",
                // Slides up on a phone and in from the right from a tablet up, and back out on close
                "transition-[translate,display,overlay] transition-discrete duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
                "max-md:translate-y-full max-md:open:translate-y-0 max-md:starting:open:translate-y-full",
                "md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-h-dvh md:w-[24rem] md:rounded-none md:rounded-l-2xl",
                "md:translate-x-full md:open:translate-x-0 md:starting:open:translate-x-full",
                // The page behind dims in step with the panel
                "backdrop:bg-black/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-300",
                "open:backdrop:bg-black/40 starting:open:backdrop:bg-black/0",
                "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
            ].join(" ")}
        >
            {shown && (
                <div className="flex flex-col gap-4 p-5">
                    {/* The grip of the sheet on a phone */}
                    <span className="mx-auto -mt-2 h-1 w-10 rounded-full bg-strong-border md:hidden" aria-hidden="true" />
                    <header className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h2 className="text-300 leading-300 font-bold text-emphasis-foreground">{shown}</h2>
                            <p className="text-100 leading-100 text-muted-foreground">
                                {formatDate(period.from, culture)} – {formatDate(period.to, culture, true)}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={w.close}
                            className="grid size-8 pointer-coarse:size-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    </header>

                    <Block title={w.priceHead}>
                        {priceResult.data?.status === "error" ? failed(priceResult.data.error.message) : !price ? loading : (
                            <>
                                {/* The two prices side by side, each the legend of its line in the chart under them */}
                                <div className="grid grid-cols-2 gap-x-4">
                                    <Price
                                        label={w.netPrice}
                                        note={w.netPriceNote}
                                        value={formatPrice(price.net_price, culture)}
                                        marker={NET_MARKER}
                                        change={price.net_price_index}
                                        base={price.net_price_prior}
                                        hint={`${lastYear}: ${formatPrice(price.net_price_prior, culture)}`}
                                    />
                                    <Price label={w.listPrice} note={w.listPriceNote} value={formatPrice(price.list_price, culture)} marker={LIST_MARKER} />
                                </div>
                                {months && <PriceChart months={months} />}
                            </>
                        )}
                    </Block>

                    <Block title={w.stock} note={w.today}>
                        {stockResult.data?.status === "error" ? failed(stockResult.data.error.message) : !stock ? loading : <Stock stock={stock} />}
                    </Block>
                </div>
            )}
        </dialog>
    );
}
