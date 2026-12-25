import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatMonth, formatMonthYear, formatWeekday, words } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
    customPeriod,
    inputDate,
    isThisMonth,
    isYear,
    monthsPeriod,
    sideBySide,
    thisMonth,
    wholeYear,
    type Period,
} from "@/queries/contoso/period";

/**
 * The period of the Contoso tabs: Month opens the months of this year to tick, one or more and
 * not only side by side; Pick dates opens ready ranges of days beside a calendar of two months.
 * In a window below 1024 pixels wide both are in the sheet of the filters and open in place.
 */

/** A pill that opens a popover, closed again by a click outside it or by Escape; in the sheet it opens in place and closes on the pill. */
function Popover({ label, pressed, wide, inSheet, children }: {
    label: ReactNode;
    pressed: boolean;
    wide?: boolean;
    inSheet?: boolean;
    children: (close: () => void) => ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        // In the sheet a list that closes on the touch moves the filter under the finger away
        if (!open || inSheet) return;
        const close = (e: MouseEvent) => {
            if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
        };
        const escape = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", escape);
        };
    }, [open, inSheet]);

    return (
        <div ref={box} className={inSheet ? "w-full" : "relative"}>
            <button
                type="button"
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                // Plain class strings: cn would drop text-200 beside the colour
                className={`flex ${inSheet ? "w-full px-4" : "px-3.5"} items-center gap-1.5 rounded-full border py-1.5 pointer-coarse:min-h-11 text-200 leading-200 font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    pressed ? "border-brand bg-brand text-on-brand" : "border-strong-border text-foreground hover:bg-hover"
                }`}
            >
                {label}
                <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", inSheet && "ml-auto", open && "rotate-180")} aria-hidden="true" />
            </button>
            {open && (
                <div className={`mt-1.5 rounded-card border border-border bg-card ${inSheet ? "p-1.5 min-[350px]:p-3" : `p-3 absolute left-0 top-full z-30 max-w-[calc(100vw-2rem)] shadow-lg ${wide ? "w-[38rem]" : "w-72"}`}`}>
                    {children(() => setOpen(false))}
                </div>
            )}
        </div>
    );
}

/** A small button of a popover, outlined, or filled while it is the period in use. */
function Choice({ on, disabled, onClick, children, className }: { on: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; className?: string }) {
    return (
        <button
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={onClick}
            className={`pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-lg px-2 py-1.5 text-200 leading-200 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 ${
                on ? "bg-brand font-semibold text-on-brand" : "text-foreground hover:bg-hover"
            } ${className ?? ""}`}
        >
            {children}
        </button>
    );
}

/** Month: the months of this year to tick, with the whole year and this month as shortcuts. A month after this one is not yet a choice. */
function MonthMenu({ period, onChange, inSheet }: { period: Period; onChange: (period: Period) => void; inSheet: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const today = new Date();
    const current = today.getMonth() + 1;
    const chosen = period.kind === "months" ? period.months : [];
    const name = (m: number) => formatMonth(new Date(today.getFullYear(), m - 1, 1), culture);
    const summary = period.kind !== "months" ? null : chosen.length === 1 ? name(chosen[0]) : isYear(period) ? w.allMonths : `${chosen.length} ${w.monthsCount}`;
    // Ticking a month adds it or takes it away; the last month chosen stays, as a period needs one
    const toggle = (m: number) => {
        const next = chosen.includes(m) ? chosen.filter((c) => c !== m) : [...chosen, m];
        if (next.length > 0) onChange(monthsPeriod(next));
    };

    return (
        <Popover inSheet={inSheet} pressed={period.kind === "months"} label={<>{w.periodMonth}{summary && <span className="font-normal">· {summary}</span>}</>}>
            {() => (
                <div role="group" aria-label={w.periodMonth}>
                    <div className="flex gap-1.5">
                        <Choice on={isYear(period)} onClick={() => onChange(wholeYear())} className="flex-1 border border-border">{w.allMonths}</Choice>
                        <Choice on={isThisMonth(period)} onClick={() => onChange(thisMonth())} className="flex-1 border border-border">{w.thisMonthChip}</Choice>
                    </div>
                    <p className="mt-2.5 mb-1.5 text-100 leading-100 text-muted-foreground">{w.pickMonths}</p>
                    <div className="grid grid-cols-3 gap-1.5">
                        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                            <Choice key={m} on={chosen.includes(m)} disabled={m > current} onClick={() => toggle(m)} className="border border-border">
                                {name(m)}
                            </Choice>
                        ))}
                    </div>
                </div>
            )}
        </Popover>
    );
}

function startOfDay(value: Date): Date {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function addDays(value: Date, days: number): Date {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate() + days);
}

/** One month of the calendar, Monday first; a day after today is not yet a choice. */
function MonthDays({ year, month, from, to, today, onPick, onHover }: {
    year: number;
    month: number;
    from: Date | null;
    to: Date | null;
    today: Date;
    onPick: (day: Date) => void;
    onHover: (day: Date | null) => void;
}) {
    const { culture } = useViewer();
    const first = new Date(year, month, 1);
    const blanks = (first.getDay() + 6) % 7;
    const length = new Date(year, month + 1, 0).getDate();
    // 1 January 2024 is a Monday: its week gives the names of the days in order
    const weekdays = Array.from({ length: 7 }, (_, i) => formatWeekday(new Date(2024, 0, 1 + i), culture));
    const time = (d: Date | null) => (d ? d.getTime() : NaN);

    return (
        <div className="min-w-0" onMouseLeave={() => onHover(null)}>
            <p className="mb-2 text-center text-200 leading-200 font-semibold text-emphasis-foreground">{formatMonthYear(first, culture)}</p>
            <div className="grid grid-cols-7 gap-y-0.5 text-center">
                {weekdays.map((d) => <span key={d} className="pb-1 text-100 leading-100 text-muted-foreground">{d}</span>)}
                {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
                {Array.from({ length }, (_, i) => {
                    const day = new Date(year, month, i + 1);
                    const t = day.getTime();
                    const isEnd = t === time(from) || t === time(to);
                    const inside = from && to && t > from.getTime() && t < to.getTime();
                    return (
                        <button
                            key={i}
                            type="button"
                            disabled={day > today}
                            onClick={() => onPick(day)}
                            onMouseEnter={() => onHover(day)}
                            aria-pressed={Boolean(isEnd || inside)}
                            aria-label={formatDate(day, culture, true)}
                            className={`pointer-coarse:min-h-11 h-8 text-200 leading-200 font-numeric outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30 ${
                                isEnd ? "rounded-full bg-brand font-semibold text-on-brand" : inside ? "bg-muted text-foreground" : "rounded-full text-foreground hover:bg-hover"
                            }`}
                        >
                            {i + 1}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/**
 * Pick dates: ready ranges of days on the left, and two months of this year side by side on the
 * right, one on a phone. A tap on a day starts the range, a tap on a second day ends it and closes
 * the popover; the days between them are shaded while the pointer moves.
 */
function RangeMenu({ period, onChange, inSheet }: { period: Period; onChange: (period: Period) => void; inSheet: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const today = startOfDay(new Date());
    const year = today.getFullYear();
    const thisMonthIndex = today.getMonth();
    const [anchor, setAnchor] = useState<Date | null>(null);
    const [hover, setHover] = useState<Date | null>(null);
    // The month on the right; the month before it stands on the left
    const [right, setRight] = useState(() => (period.kind === "custom" ? period.to.getMonth() : thisMonthIndex));
    const monday = addDays(today, -((today.getDay() + 6) % 7));
    const presets: { label: string; from: Date; to: Date }[] = [
        { label: w.today, from: today, to: today },
        { label: w.yesterday, from: addDays(today, -1), to: addDays(today, -1) },
        { label: w.thisWeek, from: monday, to: today },
        { label: w.lastWeek, from: addDays(monday, -7), to: addDays(monday, -1) },
        { label: w.last7Days, from: addDays(today, -6), to: today },
        { label: w.last30Days, from: addDays(today, -29), to: today },
    ];
    const asPeriod = (p: { from: Date; to: Date }) => customPeriod(p.from, p.to, today);
    const same = (p: Period) => period.kind === "custom" && inputDate(p.from) === inputDate(period.from) && inputDate(p.to) === inputDate(period.to);
    // While a range is being picked it runs from the first day to the day under the pointer
    const shownFrom = anchor ? (hover && hover < anchor ? hover : anchor) : period.kind === "custom" ? period.from : null;
    const shownTo = anchor ? (hover && hover > anchor ? hover : anchor) : period.kind === "custom" ? period.to : null;
    const label = period.kind === "custom" ? `${formatDate(period.from, culture)} – ${formatDate(period.to, culture)}` : w.periodPick;

    return (
        <Popover inSheet={inSheet} pressed={period.kind === "custom"} wide label={label}>
            {(close) => (
                <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                    <div className="flex flex-wrap gap-1 sm:flex-col sm:border-r sm:border-border sm:pr-3">
                        {presets.map((p) => (
                            <Choice key={p.label} on={same(asPeriod(p))} onClick={() => { onChange(asPeriod(p)); setAnchor(null); close(); }} className="text-left">
                                {p.label}
                            </Choice>
                        ))}
                    </div>
                    <div>
                        {/* Above the month titles that the calendar pulls up beside them, or a title takes the click */}
                        <div className="relative z-10 flex items-center justify-between">
                            <button type="button" aria-label={w.previousMonth} disabled={right <= 1} onClick={() => setRight(right - 1)}
                                className="pointer-coarse:size-11 grid size-7 place-items-center rounded-full text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
                                <ChevronLeft className="size-4" aria-hidden="true" />
                            </button>
                            <button type="button" aria-label={w.nextMonth} disabled={right >= thisMonthIndex} onClick={() => setRight(right + 1)}
                                className="pointer-coarse:size-11 grid size-7 place-items-center rounded-full text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
                                <ChevronRight className="size-4" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="-mt-7 pointer-coarse:-mt-8 grid gap-4 sm:grid-cols-2">
                            {[right - 1, right].map((m, i) => m < 0 ? <span key={i} className="hidden sm:block" /> : (
                                <div key={m} className={i === 0 ? "hidden sm:block" : ""}>
                                    <MonthDays
                                        year={year}
                                        month={m}
                                        from={shownFrom}
                                        to={shownTo}
                                        today={today}
                                        onHover={setHover}
                                        onPick={(day) => {
                                            if (!anchor) {
                                                setAnchor(day);
                                                return;
                                            }
                                            onChange(customPeriod(anchor, day, today));
                                            setAnchor(null);
                                            close();
                                        }}
                                    />
                                </div>
                            ))}
                        </div>
                        <p className="mt-2 text-100 leading-100 text-muted-foreground">{anchor ? w.pickEnd : w.pickStart}</p>
                    </div>
                </div>
            )}
        </Popover>
    );
}

/** The two period pills of the Contoso tabs: Month and Pick dates. On the page they show in a window of 1024 pixels or more; in a narrower one the sheet of the filters holds them (`inSheet`). */
export function PeriodBar({ period, onChange, inSheet = false }: { period: Period; onChange: (period: Period) => void; inSheet?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    return (
        <div className={inSheet ? "flex flex-col gap-3" : "flex flex-wrap items-center gap-2 max-lg:hidden"} role="group" aria-label={w.periodPick}>
            <MonthMenu inSheet={inSheet} period={period} onChange={onChange} />
            <RangeMenu inSheet={inSheet} period={period} onChange={onChange} />
        </div>
    );
}

/**
 * The period in words for the header row: "Year to date" for every month up to this one, the
 * months by name otherwise, and the dates it covers, except for months with a gap, whose names say
 * it; "Pick dates" with the dates for a range of days.
 */
export function PeriodLabel({ period }: { period: Period }) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = period.from.getFullYear();
    const name = (m: number) => formatMonth(new Date(year, m - 1, 1), culture);
    const months = period.months;
    const title =
        period.kind === "custom" ? w.periodPick
            : isYear(period) ? w.yearToDate
            : months.length >= 3 && sideBySide(months) ? `${name(months[0])} – ${name(months[months.length - 1])} ${year}`
            : `${months.map(name).join(", ")} ${year}`;
    const dates = period.kind === "custom" || sideBySide(months) ? `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}` : null;
    return (
        <span className="min-w-0 truncate text-muted-foreground">
            <span className="font-bold text-foreground">{title}</span>
            {dates && <> · {dates}</>}
        </span>
    );
}
