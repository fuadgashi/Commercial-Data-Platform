import { useCallback, useId, useMemo, type KeyboardEvent, type PointerEvent } from "react";
import { motion } from "framer-motion";

import { AnimatedNumber } from "@/components/animated-number";
import { useSize } from "@/hooks/use-size";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatEuro, formatMonth, formatMonthLetter, formatMonthYear } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SalesYear } from "@/queries/home/sales-year";
import type { SalesMonth } from "@/queries/home/sales-by-month";

/** From this width of the chart the short names of the months fit under the line, with the days of the month in progress. */
const SHORT_NAMES_FROM = 448;
const PAD = { top: 16, right: 20, bottom: 28, left: 20 };

interface HeroScrubProps {
    year: SalesYear;
    months: SalesMonth[];
    /** The scrubbed month, or null for the whole year; shared with the cards of the home page. */
    active: number | null;
    onActiveChange: (month: number | null) => void;
}

/**
 * The signature of the app: this year's sales as one large number over the line of the months.
 * Dragging across the line (finger, mouse or arrow keys) moves the number, the month and the
 * change against the prior year to the month under the pointer; letting go returns to the year.
 */
export function HeroScrub({ year, months, active, onActiveChange: setActive }: HeroScrubProps) {
    const { culture } = useViewer();
    const gradientId = useId();
    const { ref, width, height } = useSize<HTMLDivElement>();

    const ordered = useMemo(() => [...months].sort((a, b) => a.month - b.month), [months]);
    const actualMonths = useMemo(() => ordered.filter((m) => m.actual !== null), [ordered]);

    // The month in progress: the model cuts this year at today (YearToDay), so the last month holds only its first days
    const today = new Date();
    const thisYear = today.getFullYear();
    const lastActual = actualMonths[actualMonths.length - 1];
    const partial = lastActual && lastActual.month === today.getMonth() + 1 && actualMonths.length > 1 ? lastActual : null;
    const firstOf = (m: SalesMonth) => new Date(thisYear, m.month - 1, 1);
    const withDays = (m: SalesMonth) => width >= SHORT_NAMES_FROM && partial !== null && m.month === partial.month;
    const monthLabel = (m: SalesMonth) => {
        if (width < SHORT_NAMES_FROM) return formatMonthLetter(firstOf(m), culture);
        const short = formatMonth(firstOf(m), culture);
        return withDays(m) ? `${short} 1–${today.getDate()}` : short;
    };
    // December with its days ends at the edge of the chart, which cuts a label in the middle of its point
    const atEdge = (m: SalesMonth) => m.month === 12 && withDays(m);

    const geometry = useMemo(() => {
        if (width === 0 || height === 0 || ordered.length === 0) return null;
        const max = Math.max(1, ...ordered.map((m) => Math.max(m.actual ?? 0, m.prior ?? 0)));
        const innerWidth = width - PAD.left - PAD.right;
        const innerHeight = height - PAD.top - PAD.bottom;
        const x = (month: number) => PAD.left + ((month - 1) / 11) * innerWidth;
        const y = (value: number) => PAD.top + (1 - value / max) * innerHeight;
        const line = (points: { month: number; value: number | null }[]) =>
            points
                .filter((p) => p.value !== null)
                .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.month).toFixed(1)},${y(p.value as number).toFixed(1)}`)
                .join(" ");
        const solidMonths = partial ? actualMonths.slice(0, -1) : actualMonths;
        const actualPath = line(solidMonths.map((m) => ({ month: m.month, value: m.actual })));
        const fullPath = line(actualMonths.map((m) => ({ month: m.month, value: m.actual })));
        const partialPath = partial ? line(actualMonths.slice(-2).map((m) => ({ month: m.month, value: m.actual }))) : "";
        const priorPath = line(ordered.map((m) => ({ month: m.month, value: m.prior })));
        const first = actualMonths[0];
        const last = actualMonths[actualMonths.length - 1];
        const areaPath =
            first && last
                ? `${fullPath} L${x(last.month).toFixed(1)},${(height - PAD.bottom).toFixed(1)} L${x(first.month).toFixed(1)},${(height - PAD.bottom).toFixed(1)} Z`
                : "";
        return { x, y, actualPath, partialPath, priorPath, areaPath, baseline: height - PAD.bottom };
    }, [width, height, ordered, actualMonths, partial]);

    const current = active === null ? null : actualMonths.find((m) => m.month === active) ?? null;
    const last = actualMonths[actualMonths.length - 1];

    const shownValue = current ? current.actual : year.total;
    const shownChange = current ? current.index : year.index;
    const shownPrior = current ? current.prior_ytd : null;

    const pick = useCallback(
        (clientX: number, element: Element) => {
            if (!geometry || actualMonths.length === 0) return;
            const left = element.getBoundingClientRect().left;
            const px = clientX - left;
            let nearest = actualMonths[0];
            for (const m of actualMonths) {
                if (Math.abs(geometry.x(m.month) - px) < Math.abs(geometry.x(nearest.month) - px)) nearest = m;
            }
            setActive(nearest.month);
        },
        [geometry, actualMonths, setActive],
    );

    const onPointer = (event: PointerEvent<SVGSVGElement>) => {
        if (event.pointerType === "mouse" || event.buttons > 0 || event.type === "pointerdown") {
            pick(event.clientX, event.currentTarget);
        }
    };

    const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
        if (actualMonths.length === 0) return;
        const position = active === null ? actualMonths.length : actualMonths.findIndex((m) => m.month === active);
        if (event.key === "ArrowLeft") {
            event.preventDefault();
            setActive(actualMonths[Math.max(0, position - 1)].month);
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setActive(actualMonths[Math.min(actualMonths.length - 1, position + 1)].month);
        } else if (event.key === "Escape") {
            setActive(null);
        }
    };

    const changeTone = shownChange === null ? "text-muted-foreground" : shownChange >= 0 ? "text-good" : "text-bad";

    return (
        <section className="rounded-card border border-border bg-card">
            <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-12 lg:gap-10 lg:p-10">
                {/* The number */}
                <div className="flex flex-col justify-between gap-6 lg:col-span-5">
                    <div>
                        <p className="text-200 leading-200 font-bold uppercase tracking-[0.06em] text-muted-foreground">
                            {year.label}
                        </p>
                        <p className="mt-2 h-7 text-400 leading-400 font-semibold text-signal">
                            {current ? formatMonthYear(firstOf(current), culture) : thisYear}
                        </p>
                    </div>

                    {/* The number takes its size from the width of its column, so it never reaches the chart */}
                    <div aria-live="polite" className="@container">
                        <AnimatedNumber
                            value={shownValue}
                            format={(v) => formatEuro(v, culture)}
                            className="font-numeric text-[length:clamp(2.5rem,17cqi,4.25rem)] leading-[1.15] font-bold tracking-tight whitespace-nowrap text-emphasis-foreground lg:text-[length:clamp(2.5rem,17cqi,5.5rem)]"
                        />
                        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <span className={cn("text-500 leading-500 font-bold", changeTone)}>
                                {formatChange(shownChange, culture)}
                            </span>
                            <span className="text-300 leading-300 text-muted-foreground">
                                {year.prior_label}
                                {shownPrior !== null && <> · {formatEuro(shownPrior, culture)}</>}
                            </span>
                        </div>
                    </div>
                </div>

                {/* The line */}
                <div className="flex flex-col gap-2 lg:col-span-7">
                <div className="flex justify-end gap-4 text-200 leading-200 text-muted-foreground" aria-hidden="true">
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-this-year" />{thisYear}</span>
                    <span className="flex items-center gap-1.5"><span className="h-0 w-3.5 border-t-2 border-dashed border-last-year" />{thisYear - 1}</span>
                </div>
                <div ref={ref} className="relative h-48 sm:h-56 lg:h-auto lg:min-h-64 lg:flex-1">
                    {geometry && (
                        <svg
                            width={width}
                            height={height}
                            role="slider"
                            tabIndex={0}
                            aria-label={year.label ?? undefined}
                            aria-valuemin={actualMonths[0]?.month ?? 1}
                            aria-valuemax={last?.month ?? 12}
                            aria-valuenow={active ?? last?.month ?? 12}
                            aria-valuetext={current ? `${formatMonthYear(firstOf(current), culture)} ${formatEuro(current.actual, culture)}` : formatEuro(year.total, culture)}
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

                            <path d={geometry.priorPath} fill="none" stroke="var(--color-last-year)" strokeWidth={1.5} strokeDasharray="4 5" strokeLinecap="round" />

                            <motion.path
                                d={geometry.areaPath}
                                fill={`url(#${gradientId})`}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ delay: 0.5, duration: 0.8 }}
                            />
                            <motion.path
                                d={geometry.actualPath}
                                fill="none"
                                stroke="var(--color-this-year)"
                                strokeWidth={2.5}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                initial={{ pathLength: 0 }}
                                animate={{ pathLength: 1 }}
                                transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                            />
                            {geometry.partialPath && (
                                <path d={geometry.partialPath} fill="none" stroke="var(--color-this-year)" strokeWidth={2.5} strokeDasharray="2 5" strokeLinecap="round" />
                            )}

                            {ordered.map((m) => (
                                <text
                                    key={m.month}
                                    x={atEdge(m) ? width : geometry.x(m.month)}
                                    y={height - 8}
                                    textAnchor={atEdge(m) ? "end" : "middle"}
                                    className={cn(
                                        "fill-muted-foreground text-100 transition-opacity",
                                        m.month === active ? "font-bold opacity-100 fill-foreground" : "opacity-70",
                                    )}
                                >
                                    {monthLabel(m)}
                                </text>
                            ))}

                            {last && last.actual !== null && active === null && (
                                <g transform={`translate(${geometry.x(last.month)},${geometry.y(last.actual)})`}>
                                    <motion.circle
                                        r={10}
                                        fill="var(--color-this-year)"
                                        initial={{ opacity: 0.35, scale: 0.4 }}
                                        animate={{ opacity: 0, scale: 1.6 }}
                                        transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                                    />
                                    <circle r={4.5} fill="var(--color-this-year)" stroke="var(--color-card)" strokeWidth={2} />
                                </g>
                            )}

                            {current && current.actual !== null && (
                                <g>
                                    <line
                                        x1={geometry.x(current.month)}
                                        x2={geometry.x(current.month)}
                                        y1={PAD.top}
                                        y2={geometry.baseline}
                                        stroke="var(--color-strong-border)"
                                        strokeWidth={1}
                                    />
                                    {current.prior !== null && (
                                        <circle cx={geometry.x(current.month)} cy={geometry.y(current.prior)} r={3.5} fill="var(--color-card)" stroke="var(--color-last-year)" strokeWidth={1.5} />
                                    )}
                                    <circle cx={geometry.x(current.month)} cy={geometry.y(current.actual)} r={6} fill="var(--color-this-year)" stroke="var(--color-card)" strokeWidth={2.5} />
                                </g>
                            )}
                        </svg>
                    )}
                </div>
                </div>
            </div>
        </section>
    );
}
