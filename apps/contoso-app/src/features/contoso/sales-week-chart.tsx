/**
 * The weeks of this year as a chart, shared by Contoso → Items, Contoso → Partners and Distributors.
 */
import { motion, useReducedMotion } from "framer-motion";

import { useViewer } from "@/hooks/viewer.context";
import { formatMonth, formatMonthLetter, words } from "@/lib/format";
import { contosoPeriod } from "@/queries";

import type { WeekRow } from "./week-rows";

type Period = contosoPeriod.Period;

/**
 * The weeks of this year as bars grouped by month, each month's weeks side by side, the month's
 * name under them and a thin line between months: this year's sales as a solid bar in front of a
 * light bar of the same days last year, and the plan as an orange tick. The week in progress
 * stands to date; the weeks after it show last year and the plan only. The months of the period
 * stand at full strength. The week under the pointer, or held by a tap on a touch screen, stands
 * out and the others step back, and the card shows its figures. The bars grow on opening, with no
 * motion when the viewer asks for reduced motion.
 */
export function SalesWeekChart({ rows, period, active, onActive }: {
    rows: WeekRow[] | null;
    period: Period;
    active: number | null;
    onActive: (index: number | null) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const reduce = useReducedMotion();
    if (!rows) return <div className="h-32 animate-pulse rounded-xl bg-hover" aria-busy="true" />;

    const months = Array.from(new Set(rows.map((r) => r.month)));
    const max = Math.max(1, ...rows.flatMap((r) => [r.sales ?? 0, r.plan ?? 0, r.prior ?? 0]));
    const pct = (v: number | null) => `${(Math.max(0, v ?? 0) / max) * 100}%`;
    const width = (month: number) => ({ flexGrow: rows.filter((r) => r.month === month).length, flexBasis: 0 });
    const firstOf = (month: number) => new Date(new Date().getFullYear(), month - 1, 1);
    const shownMonth = active === null ? null : rows[active]?.month;

    return (
        <div className="@container flex min-w-0 flex-col gap-1.5" onMouseLeave={() => onActive(null)}>
            <div className="flex h-28 items-stretch gap-1.5" role="img" aria-label={w.figureMonthsSales}>
                {months.map((month) => (
                    <div
                        key={month}
                        className={`flex items-end gap-px border-l border-border pl-0.5 first:border-l-0 first:pl-0 ${contosoPeriod.inPeriod(period, month) ? "" : "opacity-40"}`}
                        style={width(month)}
                    >
                        {rows.map((r, i) => r.month !== month ? null : (
                            <span
                                key={i}
                                onMouseEnter={() => onActive(i)}
                                onClick={() => onActive(active === i ? null : i)}
                                className={`relative h-full flex-1 cursor-pointer rounded-sm transition-opacity duration-150 ${active === i ? "bg-hover" : ""} ${active !== null && active !== i ? "opacity-50" : ""}`}
                            >
                                <span className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-last-year/70" style={{ height: pct(r.prior) }} />
                                {r.sales !== null && (
                                    <motion.span
                                        className="absolute inset-x-[18%] bottom-0 rounded-t-[3px] bg-this-year"
                                        style={{ height: pct(r.sales), originY: 1 }}
                                        initial={reduce ? false : { scaleY: 0 }}
                                        animate={{ scaleY: 1 }}
                                        transition={{ duration: 0.45, delay: 0.1 + Math.min(i, 60) * 0.012, ease: [0.22, 1, 0.36, 1] }}
                                    />
                                )}
                                {r.plan !== null && r.plan > 0 && (
                                    <span className="absolute inset-x-0 h-0.5 rounded-full bg-plan" style={{ bottom: pct(r.plan) }} />
                                )}
                            </span>
                        ))}
                    </div>
                ))}
            </div>
            <div className="flex gap-1.5 text-[0.625rem] leading-none text-muted-foreground" aria-hidden="true">
                {months.map((month) => (
                    <span key={month} className={`truncate text-center ${shownMonth === month ? "font-semibold text-foreground" : ""}`} style={width(month)}>
                        <span className="@md:hidden">{formatMonthLetter(firstOf(month), culture)}</span>
                        <span className="hidden @md:inline">{formatMonth(firstOf(month), culture)}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}
