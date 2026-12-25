import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { History, TrendingUp } from "lucide-react";

import { AnimatedNumber } from "@/components/animated-number";
import { useSize } from "@/hooks/use-size";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatEuro, formatMonth, formatMonthLetter, formatMonthYear, formatShare, formatShortEuro, planShare, words } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inPeriod, isThisMonth, type Period } from "@/queries/contoso/period";
import type { SalesKpis } from "@/queries/contoso/sales-kpis";
import type { SalesMonth } from "@/queries/contoso/sales-months";

import { PlanProgress } from "./parts";

/** From this width of the chart the short names of the months fit under the lines. */
const SHORT_NAMES_FROM = 448;
const PAD = { top: 12, right: 12, bottom: 26, left: 62 };

function tone(value: number | null) {
    if (value === null || value === 0) return "text-muted-foreground";
    return value > 0 ? "text-good" : "text-bad";
}

/** A round top for the axis, 1, 2 or 5 times a power of ten per step, in three or four steps. */
function niceScale(max: number): { top: number; step: number } {
    const raw = max / 3;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
    return { top: Math.ceil(max / step) * step, step };
}

/** Last year and the plan of a month as the line shows them: this month to date, every other month whole. */
function charted(m: SalesMonth, thisMonth: number): { prior: number | null; plan: number | null } {
    return m.month === thisMonth ? { prior: m.prior_days, plan: m.plan_days } : { prior: m.prior, plan: m.plan };
}

/**
 * The months of this year as three lines: this year's sales, solid, up to the last complete month,
 * and dotted on to the sales of this month so far; the whole same month last year, dashed; the
 * plan, orange. This month stands to date on all three: the sales so far, the same days last year
 * and the plan to date, as the left of the card shows them, and the months after it go on from the
 * whole of this month, faded. The months of the period are shaded. Hovering, dragging or
 * the arrow keys pick the month under the pointer, whose figures the left of the card shows.
 */
function SalesLine({ months, period, active, onActive: setActive }: {
    months: SalesMonth[];
    period: Period;
    /** The month under the pointer, or null for the period. */
    active: number | null;
    onActive: (month: number | null) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const reduce = useReducedMotion();
    const gradientId = useId();
    const { ref, width, height } = useSize<HTMLDivElement>();

    const today = new Date();
    const year = today.getFullYear();
    const thisMonth = today.getMonth() + 1;
    const ordered = useMemo(() => [...months].sort((a, b) => a.month - b.month), [months]);

    const g = useMemo(() => {
        if (width === 0 || height === 0 || ordered.length === 0) return null;
        const max = Math.max(1, ...ordered.flatMap((m) => [m.sales ?? 0, m.prior ?? 0, m.plan ?? 0]));
        const { top, step } = niceScale(max);
        const innerW = width - PAD.left - PAD.right;
        const innerH = height - PAD.top - PAD.bottom;
        const x = (month: number) => PAD.left + ((month - 0.5) / 12) * innerW;
        const y = (value: number) => PAD.top + (1 - value / top) * innerH;
        const path = (points: { month: number; value: number | null }[]) =>
            points
                .filter((p) => p.value !== null)
                .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.month).toFixed(1)},${y(p.value as number).toFixed(1)}`)
                .join(" ");
        const done = ordered.filter((m) => m.month < thisMonth && m.sales !== null);
        const anchor = done[done.length - 1];
        const salesPath = path(done.map((m) => ({ month: m.month, value: m.sales })));
        // This month so far, dotted on from the last complete month
        const now = ordered.find((m) => m.month === thisMonth && m.sales !== null);
        const salesNowPath = now ? path([...(anchor ? [{ month: anchor.month, value: anchor.sales }] : []), { month: now.month, value: now.sales }]) : "";
        const first = done[0];
        const areaPath = first && anchor
            ? `${salesPath} L${x(anchor.month).toFixed(1)},${y(0).toFixed(1)} L${x(first.month).toFixed(1)},${y(0).toFixed(1)} Z`
            : "";
        return {
            x, y, step, top, baseline: y(0),
            ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step),
            salesPath, areaPath,
            salesNowPath, now: now ? { month: now.month, value: now.sales as number } : null,
            // Up to this month with this month to date, then on from the whole of this month
            priorPath: path(ordered.filter((m) => m.month <= thisMonth).map((m) => ({ month: m.month, value: charted(m, thisMonth).prior }))),
            planPath: path(ordered.filter((m) => m.month <= thisMonth).map((m) => ({ month: m.month, value: charted(m, thisMonth).plan }))),
            priorRestPath: ordered.some((m) => m.month > thisMonth) ? path(ordered.filter((m) => m.month >= thisMonth).map((m) => ({ month: m.month, value: m.prior }))) : "",
            planRestPath: ordered.some((m) => m.month > thisMonth) ? path(ordered.filter((m) => m.month >= thisMonth).map((m) => ({ month: m.month, value: m.plan }))) : "",
            // One band for each run of months of the period side by side
            bands: Array.from({ length: 12 }, (_, i) => i + 1)
                .filter((m) => inPeriod(period, m))
                .reduce<{ first: number; last: number }[]>((runs, m) => {
                    const run = runs[runs.length - 1];
                    if (run && run.last === m - 1) run.last = m;
                    else runs.push({ first: m, last: m });
                    return runs;
                }, [])
                .map((run) => ({ from: x(run.first) - innerW / 24, to: x(run.last) + innerW / 24 })),
        };
    }, [width, height, ordered, thisMonth, period]);

    const current = active === null ? null : ordered.find((m) => m.month === active) ?? null;

    const pick = (event: PointerEvent<SVGSVGElement>) => {
        if (!g || (event.pointerType !== "mouse" && event.buttons === 0 && event.type !== "pointerdown")) return;
        const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
        const month = Math.min(12, Math.max(1, Math.round(((px - PAD.left) / (width - PAD.left - PAD.right)) * 12 + 0.5)));
        setActive(month);
    };
    const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const from = active ?? thisMonth;
            setActive(Math.min(12, Math.max(1, from + (event.key === "ArrowLeft" ? -1 : 1))));
        } else if (event.key === "Escape") setActive(null);
    };

    const money = (v: number | null) => formatEuro(v, culture);

    return (
        <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-200 leading-200 text-muted-foreground" aria-hidden="true">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-this-year" />{year}</span>
                <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-last-year" />{year - 1}</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-plan" />{w.plan}</span>
            </div>
            <div ref={ref} className="relative h-56 sm:h-64 lg:h-auto lg:min-h-72 lg:flex-1">
                {g && (
                    <svg
                        width={width}
                        height={height}
                        role="slider"
                        tabIndex={0}
                        aria-label={w.salesByMonth}
                        aria-valuemin={1}
                        aria-valuemax={12}
                        aria-valuenow={active ?? thisMonth}
                        aria-valuetext={current ? `${formatMonthYear(new Date(year, current.month - 1, 1), culture)} ${money(current.sales)}` : undefined}
                        className="absolute inset-0 cursor-crosshair touch-pan-y select-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onPointerDown={pick}
                        onPointerMove={pick}
                        onPointerLeave={() => setActive(null)}
                        onPointerUp={(e) => e.pointerType !== "mouse" && setActive(null)}
                        onPointerCancel={() => setActive(null)}
                        onKeyDown={onKey}
                        onBlur={() => setActive(null)}
                    >
                        <defs>
                            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--color-this-year)" stopOpacity={0.22} />
                                <stop offset="100%" stopColor="var(--color-this-year)" stopOpacity={0} />
                            </linearGradient>
                        </defs>

                        {/* The months of the period */}
                        {g.bands.map((b) => (
                            <rect key={b.from} x={b.from} y={PAD.top} width={Math.max(0, b.to - b.from)} height={g.baseline - PAD.top} rx={8} fill="var(--color-muted)" opacity={0.55} />
                        ))}

                        {g.ticks.map((t) => (
                            <g key={t}>
                                <line x1={PAD.left} x2={width - PAD.right} y1={g.y(t)} y2={g.y(t)} stroke={t === 0 ? "var(--color-strong-border)" : "var(--color-border)"} strokeWidth={1} />
                                <text x={PAD.left - 8} y={g.y(t) + 3} textAnchor="end" className="fill-muted-foreground text-100">{t === 0 ? "0" : formatShortEuro(t, culture)}</text>
                            </g>
                        ))}

                        <path d={g.priorRestPath} fill="none" stroke="var(--color-last-year)" strokeWidth={1.5} strokeDasharray="4 5" strokeLinecap="round" opacity={0.4} />
                        <path d={g.planRestPath} fill="none" stroke="var(--color-plan)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" opacity={0.4} />
                        <path d={g.priorPath} fill="none" stroke="var(--color-last-year)" strokeWidth={1.5} strokeDasharray="4 5" strokeLinecap="round" />
                        <path d={g.planPath} fill="none" stroke="var(--color-plan)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                        {/* On opening, as on Home: this year's line draws itself from January and the area under it fades in */}
                        <motion.path
                            d={g.areaPath}
                            fill={`url(#${gradientId})`}
                            initial={reduce ? false : { opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 0.5, duration: 0.8 }}
                        />
                        <motion.path
                            d={g.salesPath}
                            fill="none"
                            stroke="var(--color-this-year)"
                            strokeWidth={2.75}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            initial={reduce ? false : { pathLength: 0 }}
                            animate={{ pathLength: 1 }}
                            transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                        />
                        {/* This month so far: dashed, as the month is not over, with a dot at its end */}
                        {/* This month so far, dotted as on Home */}
                        <g>
                            <path d={g.salesNowPath} fill="none" stroke="var(--color-this-year)" strokeWidth={2.5} strokeDasharray="2 5" strokeLinecap="round" />
                            {g.now && (
                                <g transform={`translate(${g.x(g.now.month)},${g.y(g.now.value)})`}>
                                    {/* A ring that pulses on the latest point while no month is picked, as on Home */}
                                    {active === null && !reduce && (
                                        <motion.circle
                                            r={10}
                                            fill="var(--color-this-year)"
                                            initial={{ opacity: 0.35, scale: 0.4 }}
                                            animate={{ opacity: 0, scale: 1.6 }}
                                            transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                                        />
                                    )}
                                    <circle r={4.5} fill="var(--color-this-year)" stroke="var(--color-card)" strokeWidth={2} />
                                </g>
                            )}
                        </g>

                        {ordered.map((m) => (
                            <text key={m.month} x={g.x(m.month)} y={height - 8} textAnchor="middle"
                                className={cn("fill-muted-foreground text-100", m.month === active && "font-bold fill-foreground")}>
                                {(width < SHORT_NAMES_FROM ? formatMonthLetter : formatMonth)(new Date(year, m.month - 1, 1), culture)}
                            </text>
                        ))}

                        {current && (
                            <g>
                                <line x1={g.x(current.month)} x2={g.x(current.month)} y1={PAD.top} y2={g.baseline} stroke="var(--color-strong-border)" strokeWidth={1} />
                                {charted(current, thisMonth).prior !== null && <circle cx={g.x(current.month)} cy={g.y(charted(current, thisMonth).prior as number)} r={3.5} fill="var(--color-card)" stroke="var(--color-last-year)" strokeWidth={1.5} />}
                                {charted(current, thisMonth).plan !== null && <circle cx={g.x(current.month)} cy={g.y(charted(current, thisMonth).plan as number)} r={3.5} fill="var(--color-card)" stroke="var(--color-plan)" strokeWidth={2} />}
                                {current.sales !== null && (
                                    <circle cx={g.x(current.month)} cy={g.y(current.sales)} r={5.5} fill="var(--color-this-year)" stroke="var(--color-card)" strokeWidth={2.5} />
                                )}
                            </g>
                        )}
                    </svg>
                )}
            </div>
        </div>
    );
}

/**
 * The card Sales across the page: on the left the sales of the period as one large number, the
 * plan to date (for this month with the plan of the whole month and the share of it due by today
 * as a note), and in a grey box the same days last year with the change against them; on the right
 * the line of the months of this year. While the pointer is on the line, the left shows the month
 * under it instead: its sales, the plan of the month, and the same days last year with the change;
 * for a month still to come, no sales and the whole same month last year.
 * Letting go returns to the period. The line loads apart from the number: its error or its loading
 * stays inside the card.
 */
export function SalesHero({ k, period, months, monthsError }: {
    k: SalesKpis;
    period: Period;
    /** Null while the months load. */
    months: SalesMonth[] | null;
    monthsError: string | null;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const [active, setActive] = useState<number | null>(null);
    const today = new Date();
    const year = today.getFullYear();
    const current = today.getMonth() + 1;

    // The month under the pointer, or null for the period
    const m = active === null ? null : months?.find((row) => row.month === active) ?? null;
    const ahead = m !== null && m.month > current;
    const shown = m === null
        ? { value: k.sales, change: k.sales_index, prior: k.sales_prior, priorLabel: k.same_days_label }
        : ahead
            ? { value: m.sales, change: null, prior: m.prior, priorLabel: `${year - 1} (${w.wholeMonth})` }
            : { value: m.sales, change: m.sales_index, prior: m.prior_days, priorLabel: k.same_days_label };
    const said = shown.change === null ? null : shown.change >= 0 ? w.moreThanLastYear : w.lessThanLastYear;
    const isCurrent = m !== null && m.month === current;
    // Beside the bar of this month: the plan of the whole month and the share of it due by today
    const monthNote = (planMonth: number | null, planToDate: number | null) =>
        `${w.planWholeMonth} ${formatEuro(planMonth, culture)} · ${formatShare(planShare(planToDate, planMonth), culture)} ${w.byToday}`;

    return (
        <section className="rounded-card border border-border bg-card" aria-label={w.kpiSales}>
            <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8">
                <div className="flex flex-col gap-5 lg:col-span-4">
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="flex items-center gap-2.5 text-300 leading-300 font-bold text-emphasis-foreground">
                            <span className="grid size-9 place-items-center rounded-xl bg-muted text-brand-foreground"><TrendingUp className="size-4.5" aria-hidden="true" /></span>
                            {w.kpiSales}
                        </h2>
                        {m && (
                            <span className="truncate rounded-full bg-signal/10 px-2.5 py-1 text-100 leading-100 font-semibold text-signal">
                                {formatMonthYear(new Date(year, m.month - 1, 1), culture)}{isCurrent ? ` · ${w.thisMonthSoFar}` : ""}
                            </span>
                        )}
                    </div>

                    <div aria-live="polite">
                        <AnimatedNumber
                            value={shown.value}
                            format={(v) => formatEuro(v, culture)}
                            className="font-numeric text-hero-900 leading-hero-900 font-bold tracking-tight text-emphasis-foreground"
                        />
                    </div>

                    {/* A fixed height for the plan, so the card keeps its height while the pointer moves */}
                    <div className="min-h-13">
                        {m ? (
                            !ahead && (
                                <PlanProgress
                                    label={isCurrent ? w.planToDate : w.planWholeMonth}
                                    plan={m.plan_days}
                                    sales={m.sales}
                                    change={m.plan_index}
                                    note={isCurrent ? monthNote(m.plan, m.plan_days) : null}
                                />
                            )
                        ) : isThisMonth(period) ? (
                            <PlanProgress
                                label={w.planToDate}
                                plan={k.plan}
                                sales={k.sales}
                                change={k.plan_index}
                                note={monthNote(k.plan_month, k.plan)}
                            />
                        ) : (
                            <PlanProgress label={w.planToDate} plan={k.plan} sales={k.sales} change={k.plan_index} />
                        )}
                    </div>

                    {/* The same days last year, for the period or the month under the pointer */}
                    <div className="mt-auto rounded-xl bg-muted/60 px-3.5 py-3 text-200 leading-200" aria-live="polite">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><History className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{shown.priorLabel}</span></span>
                            <span className="font-numeric font-semibold text-foreground" >{formatEuro(shown.prior, culture)}</span>
                        </div>
                        <div className="mt-1 min-h-4 text-100 leading-100">
                            {said && <span className={`font-semibold ${tone(shown.change)}`}>{formatChange(shown.change, culture)} {said}</span>}
                        </div>
                    </div>
                </div>

                <div className="flex min-w-0 flex-col lg:col-span-8">
                    {monthsError ? (
                        <p role="alert" className="text-300 leading-300 text-foreground">{monthsError}</p>
                    ) : !months ? (
                        <div className="h-56 animate-pulse rounded-xl bg-hover sm:h-64 lg:h-full" aria-busy="true" />
                    ) : (
                        <SalesLine months={months} period={period} active={active} onActive={setActive} />
                    )}
                </div>
            </div>
        </section>
    );
}
