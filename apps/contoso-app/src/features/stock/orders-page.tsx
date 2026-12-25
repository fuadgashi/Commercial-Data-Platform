import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Check, Factory, X } from "lucide-react";

import { CARD, HEAD, matches, NOTE, ordered, ROW_BUTTON, TITLE, type Sort } from "@/features/distributors/shared";
import { ChosenPill, SearchBox } from "@/features/distributors/sales-board";
import { SortHead } from "@/features/distributors/sort";
import { useRows } from "@/features/distributors/use-rows";
import { Bars, Tag } from "@/features/contoso/parts";
import { Figure, Percent } from "@/features/contoso/profit-page";
import { useSize } from "@/hooks/use-size";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatMonth, formatMonthYear, formatWhole, splitItemName, words } from "@/lib/format";
import { cn } from "@/lib/utils";
import { stockOrders } from "@/queries";
import type { Distributor, Figures, ItemRow, Month } from "@/queries/stock/orders";
import type { Filters } from "@/queries/contoso/filters";

type OrderWords = ReturnType<typeof words>["ordersPage"];

/** The model's colour of a balance short by at least one whole pack. */
const SHORT = "bad";
const centralShort = (r: ItemRow) => r.central_short === SHORT;
const productionShort = (r: ItemRow) => r.production_short === SHORT;

/** The chosen product, or every product when null; a tap on a row of either list sets it, a second tap clears it. */
interface Choice {
    chosen: ItemRow | null;
    onChoose: (row: ItemRow) => void;
}

/** A product's name in bold and its variant and pack under it in grey, the full name on hover. */
function ItemName({ description, blank }: { description: string | null; blank: string }) {
    const { name, variant } = splitItemName(description ?? blank);
    return (
        <span className="grid min-w-0 gap-0.5" title={description ?? undefined}>
            <span className="truncate font-semibold text-foreground">{name}</span>
            {variant && <span className={`truncate ${NOTE}`}>{variant}</span>}
        </span>
    );
}

/** The box with a description that a part of a row shows under the pointer, as the box of the figures. */
const TIP = "pointer-events-none rounded-xl border border-strong-border bg-card px-3.5 py-2.5 text-200 leading-200 text-foreground shadow-container-16";
const TIP_WIDTH = 256;

/**
 * A part of a row that shows `text` under the pointer, in a box fixed to the window, so a list that scrolls does not cut it:
 * under the part, or above it near the bottom of the window. Scrolling hides it.
 */
function Tip({ text, children, className = "" }: { text: string; children: ReactNode; className?: string }) {
    const ref = useRef<HTMLSpanElement>(null);
    const [at, setAt] = useState<{ left: number; top: number; above: boolean } | null>(null);
    useEffect(() => {
        if (!at) return;
        const hide = () => setAt(null);
        window.addEventListener("scroll", hide, true);
        return () => window.removeEventListener("scroll", hide, true);
    }, [at]);
    const show = () => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        const above = r.bottom + 140 > window.innerHeight;
        setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - TIP_WIDTH - 8)), top: above ? r.top - 6 : r.bottom + 6, above });
    };
    return (
        <span ref={ref} className={className} onMouseEnter={show} onMouseLeave={() => setAt(null)}>
            {children}
            {at && createPortal(<span role="tooltip" className={`${TIP} fixed z-50 ${at.above ? "-translate-y-full" : ""}`} style={{ left: at.left, top: at.top, width: TIP_WIDTH }}>{text}</span>, document.body)}
        </span>
    );
}

// ---------------------------------------------------------------------------------------------
// The figures

/** Sold to date, Orders to come, Expected year and Products short, of every product or of the chosen one. */
function OrderFigures({ filters, itemNo }: { filters: Filters; itemNo: string | null }) {
    const { culture } = useViewer();
    const o = words(culture).ordersPage;
    const { rows, instead } = useRows<Figures>(stockOrders.figuresQuery(filters, itemNo), "h-28");
    if (instead) return instead;
    const f = rows[0];
    const whole = (v: number | null | undefined) => formatWhole(v ?? null, culture);
    return (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label={o.soldTitle} value={whole(f?.actual)} note={`${o.sameDaysLastYear} ${whole(f?.prior_ytd)}`} tip={o.tipSold}>
                <Percent value={f?.actual_change ?? null} base={f?.prior_ytd ?? null} />
            </Figure>
            <Figure label={o.ytgTitle} value={whole(f?.ytg)} note={`${o.sameDaysLastYear} ${whole(f?.prior_ytg)}`} tip={o.tipYtg}>
                <Percent value={f?.ytg_change ?? null} base={f?.prior_ytg ?? null} />
            </Figure>
            <Figure label={o.yearTitle} value={whole(f?.projected)} note={`${o.plan} ${whole(f?.plan)}`} tip={o.tipYear} end>
                <Percent value={f?.plan_change ?? null} base={f?.plan ?? null} />
            </Figure>
            <Figure label={o.shortTitle} value={whole(f?.short_central)} note={o.shortWithProduction(whole(f?.short_production))} tip={o.tipShort} end>
                <span className="text-muted-foreground">{o.inCentral}</span>
            </Figure>
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// The months

const PAD = { top: 16, right: 20, bottom: 28, left: 20 };
/** The width in pixels from which the names of all twelve months fit under the chart; a narrower chart names every second month. */
const ALL_MONTHS_FROM = 380;

/** This year's quantity of a month: what was sold in a month that has ended, what was sold and is still expected from the month in progress on. */
function thisYearOf(m: Month, current: number): number | null {
    if (m.month < current) return m.actual;
    return m.actual === null && m.ytg === null ? null : (m.actual ?? 0) + (m.ytg ?? 0);
}

/**
 * The months as lines, in the style of the line of Home: this year solid with its shade under it, drawn in on load, up to the
 * last month that has ended; from there a dashed line in the same colour to December, the month in progress and the months
 * to come as sold plus expected; last year dashed in grey and the plan in its colour. A pointer, a finger or the arrow keys
 * move a guide over the months, and the strip above names the month with its four quantities.
 */
function MonthLines({ rows, o }: { rows: Month[]; o: OrderWords }) {
    const { culture } = useViewer();
    const gradientId = useId();
    const { ref, width, height } = useSize<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const today = new Date();
    const year = today.getFullYear();
    const current = today.getMonth() + 1;
    const months = useMemo(() => [...rows].sort((a, b) => a.month - b.month), [rows]);

    const geometry = useMemo(() => {
        if (width === 0 || height === 0 || months.length === 0) return null;
        const max = Math.max(1, ...months.map((m) => Math.max(thisYearOf(m, current) ?? 0, m.prior ?? 0, m.plan ?? 0)));
        const innerWidth = width - PAD.left - PAD.right;
        const innerHeight = height - PAD.top - PAD.bottom;
        const x = (month: number) => PAD.left + ((month - 1) / 11) * innerWidth;
        const y = (value: number) => PAD.top + (1 - value / max) * innerHeight;
        const line = (points: { month: number; value: number | null }[]) =>
            points
                .filter((p) => p.value !== null)
                .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.month).toFixed(1)},${y(p.value as number).toFixed(1)}`)
                .join(" ");
        const ended = months.filter((m) => m.month < current && m.actual !== null);
        const ahead = months.filter((m) => m.month >= current);
        const lastEnded = ended[ended.length - 1];
        const soldPath = line(ended.map((m) => ({ month: m.month, value: m.actual })));
        const expectedPath = line([...(lastEnded ? [{ month: lastEnded.month, value: lastEnded.actual }] : []), ...ahead.map((m) => ({ month: m.month, value: thisYearOf(m, current) }))]);
        const first = ended[0];
        const areaPath = first && lastEnded ? `${soldPath} L${x(lastEnded.month).toFixed(1)},${(height - PAD.bottom).toFixed(1)} L${x(first.month).toFixed(1)},${(height - PAD.bottom).toFixed(1)} Z` : "";
        return {
            x, y, soldPath, expectedPath, areaPath, lastEnded,
            priorPath: line(months.map((m) => ({ month: m.month, value: m.prior }))),
            planPath: line(months.map((m) => ({ month: m.month, value: m.plan }))),
            baseline: height - PAD.bottom,
        };
    }, [width, height, months, current]);

    const pick = useCallback(
        (clientX: number, element: Element) => {
            if (!geometry || months.length === 0) return;
            const px = clientX - element.getBoundingClientRect().left;
            let nearest = months[0];
            for (const m of months) if (Math.abs(geometry.x(m.month) - px) < Math.abs(geometry.x(nearest.month) - px)) nearest = m;
            setActive(nearest.month);
        },
        [geometry, months],
    );
    const onPointer = (event: PointerEvent<SVGSVGElement>) => {
        if (event.pointerType === "mouse" || event.buttons > 0 || event.type === "pointerdown") pick(event.clientX, event.currentTarget);
    };
    const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
        if (months.length === 0) return;
        const at = months.findIndex((m) => m.month === (active ?? current));
        if (event.key === "ArrowLeft") {
            event.preventDefault();
            setActive(months[Math.max(0, at - 1)].month);
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setActive(months[Math.min(months.length - 1, at + 1)].month);
        } else if (event.key === "Escape") setActive(null);
    };

    const shown = months.find((m) => m.month === (active ?? current)) ?? months[months.length - 1];
    const whole = (v: number | null) => formatWhole(v, culture);
    const fact = (label: string, value: string, swatch: ReactNode) => (
        <span className="inline-flex items-baseline gap-1.5">
            {swatch}
            <span className="text-muted-foreground">{label}</span>
            <span className="font-numeric font-semibold text-foreground">{value}</span>
        </span>
    );
    const lineSwatch = (className: string) => <span className={`inline-block h-0 w-3.5 self-center ${className}`} aria-hidden="true" />;
    const point = shown && geometry ? thisYearOf(shown, current) : null;

    return (
        <div className="grid gap-3">
            {shown && (
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl bg-muted/60 px-3 py-2 text-200 leading-200" aria-live="polite">
                    <span className="font-bold text-signal">{formatMonthYear(new Date(year, shown.month - 1, 1), culture)}</span>
                    {fact(o.sold, whole(shown.actual), lineSwatch("border-t-2 border-this-year"))}
                    {(shown.ytg ?? 0) > 0 && fact(o.forecast, whole(shown.ytg), lineSwatch("border-t-2 border-dashed border-this-year"))}
                    {fact(o.lastYear, whole(shown.prior), lineSwatch("border-t-2 border-dashed border-last-year"))}
                    {fact(o.plan, whole(shown.plan), lineSwatch("border-t-2 border-plan"))}
                </div>
            )}
            <div ref={ref} className="relative h-56 sm:h-64">
                {geometry && (
                    <svg
                        width={width}
                        height={height}
                        role="slider"
                        tabIndex={0}
                        aria-label={o.monthsTitle}
                        aria-valuemin={1}
                        aria-valuemax={12}
                        aria-valuenow={active ?? current}
                        aria-valuetext={shown ? `${formatMonthYear(new Date(year, shown.month - 1, 1), culture)} ${whole(point)}` : undefined}
                        className="absolute inset-0 cursor-crosshair touch-pan-y select-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onPointerDown={onPointer}
                        onPointerMove={onPointer}
                        onPointerLeave={() => setActive(null)}
                        onPointerUp={(e) => e.pointerType !== "mouse" && setActive(null)}
                        onPointerCancel={() => setActive(null)}
                        onKeyDown={onKey}
                        onBlur={() => setActive(null)}
                    >
                        <defs>
                            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--color-this-year)" stopOpacity={0.28} />
                                <stop offset="100%" stopColor="var(--color-this-year)" stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <line x1={PAD.left} x2={width - PAD.right} y1={geometry.baseline} y2={geometry.baseline} stroke="var(--color-strong-border)" strokeWidth={1} />
                        <path d={geometry.planPath} fill="none" stroke="var(--color-plan)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
                        <path d={geometry.priorPath} fill="none" stroke="var(--color-last-year)" strokeWidth={1.5} strokeDasharray="4 5" strokeLinecap="round" />
                        <motion.path key={`area-${geometry.areaPath}`} d={geometry.areaPath} fill={`url(#${gradientId})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.8 }} />
                        <motion.path
                            key={`sold-${geometry.soldPath}`}
                            d={geometry.soldPath}
                            fill="none"
                            stroke="var(--color-this-year)"
                            strokeWidth={2.5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            initial={{ pathLength: 0 }}
                            animate={{ pathLength: 1 }}
                            transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                        />
                        <motion.path
                            key={`expected-${geometry.expectedPath}`}
                            d={geometry.expectedPath}
                            fill="none"
                            stroke="var(--color-this-year)"
                            strokeWidth={2.5}
                            strokeDasharray="3 6"
                            strokeLinecap="round"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 1, duration: 0.6 }}
                        />
                        {months.filter((m) => width >= ALL_MONTHS_FROM || m.month === active || (m.month % 2 === 1 && (active === null || Math.abs(m.month - active) > 1))).map((m) => (
                            <text
                                key={m.month}
                                x={geometry.x(m.month)}
                                y={height - 8}
                                textAnchor="middle"
                                className={cn("fill-muted-foreground text-100 transition-opacity", m.month === active ? "fill-foreground font-bold opacity-100" : "opacity-70")}
                            >
                                {formatMonth(new Date(year, m.month - 1, 1), culture)}
                            </text>
                        ))}
                        {active === null && geometry.lastEnded && geometry.lastEnded.actual !== null && (
                            <g transform={`translate(${geometry.x(geometry.lastEnded.month)},${geometry.y(geometry.lastEnded.actual)})`}>
                                <motion.circle r={10} fill="var(--color-this-year)" initial={{ opacity: 0.35, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} />
                                <circle r={4.5} fill="var(--color-this-year)" stroke="var(--color-card)" strokeWidth={2} />
                            </g>
                        )}
                        {active !== null && shown && (
                            <g>
                                <line x1={geometry.x(shown.month)} x2={geometry.x(shown.month)} y1={PAD.top} y2={geometry.baseline} stroke="var(--color-strong-border)" strokeWidth={1} />
                                {shown.plan !== null && <circle cx={geometry.x(shown.month)} cy={geometry.y(shown.plan)} r={3.5} fill="var(--color-card)" stroke="var(--color-plan)" strokeWidth={1.5} />}
                                {shown.prior !== null && <circle cx={geometry.x(shown.month)} cy={geometry.y(shown.prior)} r={3.5} fill="var(--color-card)" stroke="var(--color-last-year)" strokeWidth={1.5} />}
                                {point !== null && (
                                    <circle
                                        cx={geometry.x(shown.month)}
                                        cy={geometry.y(point)}
                                        r={6}
                                        fill={shown.month < current ? "var(--color-this-year)" : "var(--color-card)"}
                                        stroke={shown.month < current ? "var(--color-card)" : "var(--color-this-year)"}
                                        strokeWidth={2.5}
                                    />
                                )}
                            </g>
                        )}
                    </svg>
                )}
            </div>
            <p className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${NOTE}`} aria-hidden="true">
                <span className="inline-flex items-center gap-1.5">{lineSwatch("border-t-2 border-this-year")}{o.sold}</span>
                <span className="inline-flex items-center gap-1.5">{lineSwatch("border-t-2 border-dashed border-this-year")}{o.expectedLine}</span>
                <span className="inline-flex items-center gap-1.5">{lineSwatch("border-t-2 border-dashed border-last-year")}{o.lastYear}</span>
                <span className="inline-flex items-center gap-1.5">{lineSwatch("border-t-2 border-plan")}{o.plan}</span>
            </p>
        </div>
    );
}

/** The card of the months, of every product or of the chosen one, whose name the note gives. */
function MonthsCard({ filters, chosen }: { filters: Filters; chosen: ItemRow | null }) {
    const { culture } = useViewer();
    const o = words(culture).ordersPage;
    const { rows, instead } = useRows<Month>(stockOrders.monthsQuery(filters, chosen?.item_no ?? null), "h-72");
    return (
        <section className={`${CARD} gap-3`} aria-label={o.monthsTitle}>
            <div>
                <h2 className={TITLE}>{o.monthsTitle}</h2>
                <p className={NOTE}>{chosen ? o.ofItem(chosen.description ?? "") : o.monthsNote}</p>
            </div>
            {instead ?? <MonthLines rows={rows} o={o} />}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The distributors

/** Each distributor's forecast to 31 December against the same days last year, on one scale, the largest first; of every product or of the chosen one. */
function DistributorsCard({ filters, chosen }: { filters: Filters; chosen: ItemRow | null }) {
    const { culture } = useViewer();
    const o = words(culture).ordersPage;
    const { rows, instead } = useRows<Distributor>(stockOrders.distributorsQuery(filters, chosen?.item_no ?? null), "h-72");
    const max = Math.max(1, ...rows.map((r) => Math.max(r.ytg ?? 0, r.prior_ytg ?? 0)));
    return (
        <section className={`${CARD} gap-3`} aria-label={o.distributorsTitle}>
            <div>
                <h2 className={TITLE}>{o.distributorsTitle}</h2>
                <p className={NOTE}>{chosen ? o.ofItem(chosen.description ?? "") : o.distributorsNote}</p>
            </div>
            {instead ?? (rows.length === 0 ? (
                <p className={NOTE}>{o.noDistributors}</p>
            ) : (
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-3.5">
                    {rows.map((r) => (
                        <li key={r.distributor ?? ""} className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
                            <span className="flex items-baseline justify-between gap-3 text-200 leading-200">
                                <span className="truncate font-semibold text-foreground">{r.distributor}</span>
                                <span className="flex shrink-0 items-baseline gap-2">
                                    <Tag value={r.change} base={r.prior_ytg} label={`${o.sameDaysLastYear} ${formatWhole(r.prior_ytg, culture)}`} />
                                    <span className="font-numeric font-semibold text-foreground">{formatWhole(r.ytg, culture)}</span>
                                </span>
                            </span>
                            <Bars f={{ sales: r.ytg, prior: r.prior_ytg }} max={max} withPlan={false} />
                            <span className={`text-right font-numeric ${NOTE}`}>{`${o.lastYear} ${formatWhole(r.prior_ytg, culture)}`}</span>
                        </li>
                    ))}
                </ul>
            ))}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// Whether the stock covers the orders to come

type Verdict = "enough" | "production" | "missing";

/** The answer of a product, from the model's colour measures: the central store covers it, the production store covers the rest, or neither does. */
const verdictOf = (r: ItemRow): Verdict => (productionShort(r) ? "missing" : centralShort(r) ? "production" : "enough");

/** The quantity of the answer: what is left in the central store, what to take from production, or what is missing even with production. */
function quantityOf(r: ItemRow, verdict: Verdict): number | null {
    if (verdict === "enough") return r.central_balance;
    const balance = verdict === "production" ? r.central_balance : r.production_balance;
    return balance === null ? null : -balance;
}

const VERDICT_ICON = { enough: Check, production: Factory, missing: X } as const;
const VERDICT_TONE = { enough: "bg-muted text-foreground", production: "bg-bad/10 text-bad", missing: "bg-bad text-destructive-foreground" } as const;

/** The answer as a pill with its icon and word, and under it the quantity in words: left over, take from production, or short. */
function VerdictCell({ row, o }: { row: ItemRow; o: OrderWords }) {
    const { culture } = useViewer();
    const verdict = verdictOf(row);
    const Icon = VERDICT_ICON[verdict];
    const quantity = formatWhole(quantityOf(row, verdict), culture);
    return (
        <Tip text={o.hoverVerdict[verdict](quantity)} className="grid justify-items-end gap-1 text-right">
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-100 leading-100 font-semibold whitespace-nowrap ${VERDICT_TONE[verdict]}`}>
                <Icon className="size-3 shrink-0" aria-hidden="true" />
                {verdict === "missing" ? o.verdictMissing(quantity) : o.verdict[verdict]}
            </span>
            {verdict !== "missing" && <span className="font-numeric text-100 leading-100 whitespace-nowrap text-muted-foreground">{o.verdictNote[verdict](quantity)}</span>}
        </Tip>
    );
}

/**
 * The stock against the orders to come as one bar: the central store dark, the production store light, and a thin line at the
 * orders to come. Past the line the stock is enough; short of it, the empty part up to the line is what is missing. The bar
 * reaches at most twice the orders, so the line stays readable; the numbers stand under it.
 */
function CoverBar({ row, o }: { row: ItemRow; o: OrderWords }) {
    const { culture } = useViewer();
    const demand = Math.max(0, row.ytg ?? 0);
    const central = Math.max(0, row.central ?? 0);
    const production = Math.max(0, row.production ?? 0);
    const scale = Math.max(1, demand > 0 ? Math.min(Math.max(demand, central + production), demand * 2) : central + production);
    const share = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
    const verdict = verdictOf(row);
    const whole = (v: number) => formatWhole(v, culture);
    return (
        <Tip text={o.hoverBar[verdict](whole(central), whole(production), whole(demand))} className="grid gap-1.5">
            <span className="relative block h-2.5" aria-hidden="true">
                <span className="absolute inset-0 overflow-hidden rounded-full bg-muted">
                    <span className="absolute inset-y-0 left-0 bg-this-year" style={{ width: share(central) }} />
                    <span className="absolute inset-y-0 bg-this-year/35" style={{ left: share(central), width: share(production) }} />
                    {verdict !== "enough" && <span className="absolute inset-y-0 bg-bad/15" style={{ left: share(central + production), width: share(Math.max(0, demand - central - production)) }} />}
                </span>
                {demand > 0 && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: share(demand) }} />}
            </span>
            <span className="flex flex-wrap gap-x-2 font-numeric text-100 leading-100 text-muted-foreground">
                <span><span className="font-semibold text-foreground">{formatWhole(central, culture)}</span> {o.centralShort}</span>
                {production > 0 && <span>+ {formatWhole(production, culture)} {o.productionShort}</span>}
            </span>
        </Tip>
    );
}

// ---------------------------------------------------------------------------------------------
// The products short

type Short = "central" | "production" | "covered";

const SHORT_GRID = "grid grid-cols-[minmax(0,1fr)_8.5rem_4.5rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";

const isShort: Record<Short, (r: ItemRow) => boolean> = {
    central: centralShort,
    production: productionShort,
    covered: (r) => centralShort(r) && !productionShort(r),
};

/**
 * Products short: three chips with their counts, Short in Central, Short even with production and Covered by production,
 * then the products of the chosen chip, the most short first, each with its answer and the orders to come. A tap on a
 * product chooses it for the page.
 */
function ShortCard({ rows, instead, chosen, onChoose }: { rows: ItemRow[]; instead: ReactNode } & Choice) {
    const { culture } = useViewer();
    const w = words(culture);
    const o = w.ordersPage;
    const whole = (v: number | null) => formatWhole(v, culture);
    const [chip, setChip] = useState<Short>("central");
    const short = (r: ItemRow) => quantityOf(r, verdictOf(r)) ?? 0;
    const list = rows.filter(isShort[chip]).sort((a, b) => (verdictOf(a) === verdictOf(b) ? short(b) - short(a) : verdictOf(a) === "missing" ? -1 : 1));
    return (
        <section className={`${CARD} gap-3 lg:h-full lg:min-h-0`} aria-label={o.shortListTitle}>
            <div>
                <h2 className={TITLE}>{o.shortListTitle}</h2>
                <p className={NOTE}>{o.shortListNote}</p>
            </div>
            {instead ?? (
                <>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={o.shortListTitle}>
                        {(["central", "production", "covered"] as const).map((key) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={chip === key}
                                onClick={() => setChip(key)}
                                title={o.tipChip[key]}
                                className={`pointer-coarse:min-h-11 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-200 leading-200 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring ${chip === key ? "border-transparent bg-accent text-emphasis-foreground" : "border-strong-border text-muted-foreground hover:bg-hover hover:text-foreground"}`}
                            >
                                {o.chip[key]}
                                <span className={`font-numeric ${key !== "covered" && rows.some(isShort[key]) ? "text-bad" : "font-normal"}`}>{whole(rows.filter(isShort[key]).length)}</span>
                            </button>
                        ))}
                    </div>
                    {list.length === 0 ? (
                        <p className="px-2 text-200 leading-200 text-muted-foreground">{o.noShort[chip]}</p>
                    ) : (
                        <div className="max-h-[34rem] overflow-y-auto overscroll-contain rounded-xl border border-border lg:max-h-none lg:min-h-0 lg:flex-1" tabIndex={0} aria-label={o.chip[chip]}>
                            <div className={`${SHORT_GRID} sticky top-0 z-10 border-b border-strong-border bg-card px-3 py-2 ${HEAD}`}>
                                <span>{`${o.item} (${whole(list.length)})`}</span>
                                <Tip text={o.tipVerdictHead} className="text-right">{o.verdictTitle}</Tip>
                                <Tip text={o.tipDemand} className="text-right">{o.demandShort}</Tip>
                            </div>
                            <ul className="px-1">
                                {list.map((r) => {
                                    const isChosen = chosen?.item_no === r.item_no;
                                    return (
                                        <li key={r.item_no} className="border-b border-border last:border-b-0">
                                            <button type="button" aria-pressed={isChosen} onClick={() => onChoose(r)} className={`pointer-coarse:min-h-11 ${SHORT_GRID} ${ROW_BUTTON} py-2 text-200 leading-200 ${isChosen ? "bg-accent" : ""}`}>
                                                <ItemName description={r.description} blank={w.filterBlank} />
                                                <VerdictCell row={r} o={o} />
                                                <Tip text={o.hoverDemand(whole(r.ytg), whole(r.actual))} className="text-right font-numeric font-semibold text-foreground">{whole(r.ytg)}</Tip>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The table of the products

type Column = "name" | "ytg" | "central" | "central_balance";

/** On a phone the product on its own line, then the orders to come and the answer; from a tablet up the stock bar between them. */
const TABLE_GRID = "grid items-center gap-x-4 grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_5.5rem_minmax(7rem,10rem)_8.5rem]";
const FROM_TABLET = "hidden sm:grid";

function value(row: ItemRow, key: Column): string | number | null {
    return key === "name" ? row.description : row[key];
}

/**
 * Orders by product, a row read as a sentence: the product, with the stock at the distributors under it in grey,
 * outside the answer; Demand to 31 Dec, the orders to come with the sales this year under them; Our stock today, the bar of
 * the central store and the production store against the orders; and Enough?, the answer with its quantity. Every head
 * sorts; a tap chooses the product for the page.
 */
function ItemsCard({ rows, instead, chosen, onChoose }: { rows: ItemRow[]; instead: ReactNode } & Choice) {
    const { culture } = useViewer();
    const w = words(culture);
    const o = w.ordersPage;
    const whole = (v: number | null) => formatWhole(v, culture);
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort<Column>>({ key: "ytg", descending: true });
    const shown = ordered(rows.filter((r) => matches(r.description, search)), sort, value, culture);
    const head = (id: Column, label: string, tip: string, at = "grid") => (
        <Tip text={tip} className={`${at} justify-items-end`}>
            <SortHead id={id} label={label} sort={sort} onSort={setSort} end className="flex" />
        </Tip>
    );
    return (
        <section className={`${CARD} gap-3 lg:h-full lg:min-h-0`} aria-label={o.tableTitle}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{o.tableTitle}</h2>
                    <p className={NOTE}>{o.tableNote}</p>
                </div>
                <div className="w-full sm:w-56">
                    <SearchBox label={o.search} value={search} onChange={setSearch} />
                </div>
            </div>
            <p className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${NOTE}`}>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-this-year" aria-hidden="true" />{o.legendCentral}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-this-year/35" aria-hidden="true" />{o.legendProduction}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 rounded-full bg-foreground" aria-hidden="true" />{o.legendDemand}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-bad/15" aria-hidden="true" />{o.legendMissing}</span>
            </p>
            {instead ?? (
                <div className="max-h-[34rem] overflow-y-auto overscroll-contain rounded-xl border border-border lg:max-h-none lg:min-h-0 lg:flex-1" tabIndex={0} aria-label={o.tableTitle}>
                    <div className={`${TABLE_GRID} sticky top-0 z-10 border-b border-strong-border bg-card px-4 py-2.5 ${HEAD}`}>
                        <SortHead id="name" label={`${o.item} (${whole(shown.length)})`} sort={sort} onSort={setSort} className="flex" />
                        {head("ytg", o.demand, o.tipDemand)}
                        <Tip text={o.tipStock} className={FROM_TABLET}>
                            <SortHead id="central" label={o.stockToday} sort={sort} onSort={setSort} className="flex" />
                        </Tip>
                        {head("central_balance", o.verdictTitle, o.tipVerdictHead)}
                    </div>
                    <ul className="px-1">
                        {shown.map((r) => {
                            const isChosen = chosen?.item_no === r.item_no;
                            return (
                                <li key={r.item_no} className="border-b border-border last:border-b-0">
                                    <button type="button" aria-pressed={isChosen} onClick={() => onChoose(r)} className={`pointer-coarse:min-h-11 ${TABLE_GRID} ${ROW_BUTTON} px-3 py-2.5 text-200 leading-200 ${isChosen ? "bg-accent" : ""}`}>
                                        <span className="grid min-w-0 gap-0.5">
                                            <ItemName description={r.description} blank={w.filterBlank} />
                                            <Tip text={o.hoverDistributors(whole(r.distributors))} className={`truncate font-numeric ${NOTE}`}>{o.atDistributors(whole(r.distributors))}</Tip>
                                        </span>
                                        <Tip text={o.hoverDemand(whole(r.ytg), whole(r.actual))} className="grid justify-items-end gap-0.5 text-right">
                                            <span className="font-numeric text-300 leading-300 font-bold text-emphasis-foreground">{whole(r.ytg)}</span>
                                            <span className="font-numeric text-100 leading-100 whitespace-nowrap text-muted-foreground">{o.soldShort} {whole(r.actual)}</span>
                                        </Tip>
                                        <span className={FROM_TABLET}><CoverBar row={r} o={o} /></span>
                                        <VerdictCell row={r} o={o} />
                                    </button>
                                </li>
                            );
                        })}
                        {shown.length === 0 && <li className={`px-2 py-3 ${NOTE}`}>{o.noRows}</li>}
                    </ul>
                </div>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Stock → Orders: what the distributors sold this year, what they will still order to 31 December, the year against the
 * plan, and whether the central store, alone or with the production store, covers it. A tap on a product in Products short
 * or in the table chooses it: the figures, the months and the distributors read it alone, under a pill with a cross that
 * returns to every product. The filters on the items apply.
 */
export function OrdersPage() {
    const { culture } = useViewer();
    const o = words(culture).ordersPage;
    const { filters } = useContoso();
    const { rows, instead } = useRows<ItemRow>(stockOrders.itemsQuery(filters), "h-72");
    const [chosenNo, setChosenNo] = useState<string | null>(null);
    // A product the filters leave out is no longer chosen
    const chosen = rows.find((r) => r.item_no === chosenNo) ?? null;
    const onChoose = (row: ItemRow) => setChosenNo((no) => (no === row.item_no ? null : row.item_no));
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <div className="flex min-h-8 flex-wrap items-center gap-2">
                {chosen ? (
                    <ChosenPill label={o.chosen} name={chosen.description ?? chosen.item_no} all={o.allItems} onClear={() => setChosenNo(null)} />
                ) : (
                    <p className={NOTE}>{o.chooseHint}</p>
                )}
            </div>
            <OrderFigures filters={filters} itemNo={chosen?.item_no ?? null} />
            <div className="grid gap-(--grid-gap) lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <MonthsCard filters={filters} chosen={chosen} />
                <DistributorsCard filters={filters} chosen={chosen} />
            </div>
            <div className="grid gap-(--grid-gap) lg:h-[44rem] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <ShortCard rows={rows} instead={instead} chosen={chosen} onChoose={onChoose} />
                <ItemsCard rows={rows} instead={instead} chosen={chosen} onChoose={onChoose} />
            </div>
        </div>
    );
}
