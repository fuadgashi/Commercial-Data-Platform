/**
 * The period of the Contoso tabs and its date filter. The period is set as a date filter on
 * `date`, as the report's date slicer does: the prior-year measures (`PrevYear`) compare the same
 * days only under one. Every period lies in this year up to today, as the `… Actual Year`
 * measures (`YearToDay`) count this year only.
 *
 * A period is either months of this year, any of them and not only side by side, chosen under
 * Month, or a range of days chosen under Pick dates. Every month up to this one is the year to
 * date; this month alone is this month.
 */
export type PeriodKind = "months" | "custom";

export interface Period {
    kind: PeriodKind;
    /** The first and the last day the period covers; for months, the first day of the first month to the end of the last, today at the latest. */
    from: Date;
    to: Date;
    /** The months chosen, 1 to 12 in order; empty for a range of days. */
    months: readonly number[];
}

/** A period longer than this many days lists and draws months, not days. */
export const MAX_DAYS = 31;

function startOfDay(value: Date): Date {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

/** Months of this year, in order and without a month after this one; this month when none is left. */
export function monthsPeriod(months: readonly number[], today = new Date()): Period {
    const current = today.getMonth() + 1;
    const kept = [...new Set(months)].filter((m) => Number.isInteger(m) && m >= 1 && m <= current).sort((a, b) => a - b);
    const chosen = kept.length > 0 ? kept : [current];
    const year = today.getFullYear();
    const end = new Date(year, chosen[chosen.length - 1], 0);
    const last = startOfDay(today);
    return { kind: "months", from: new Date(year, chosen[0] - 1, 1), to: end > last ? last : end, months: chosen };
}

/** This month up to today: the period the tabs open with. */
export function thisMonth(today = new Date()): Period {
    return monthsPeriod([today.getMonth() + 1], today);
}

/** Every month of this year up to today: the year to date. */
export function wholeYear(today = new Date()): Period {
    return monthsPeriod(Array.from({ length: today.getMonth() + 1 }, (_, i) => i + 1), today);
}

/** A chosen range, kept inside this year up to today and put in order. */
export function customPeriod(a: Date, b: Date, today = new Date()): Period {
    const first = new Date(today.getFullYear(), 0, 1);
    const last = startOfDay(today);
    const clamp = (d: Date) => new Date(Math.min(Math.max(startOfDay(d).getTime(), first.getTime()), last.getTime()));
    const [from, to] = [clamp(a), clamp(b)].sort((x, y) => x.getTime() - y.getTime());
    return { kind: "custom", from, to, months: [] };
}

/** True for every month of this year up to this one: the year to date. */
export function isYear(period: Period, today = new Date()): boolean {
    return period.kind === "months" && period.months.length === today.getMonth() + 1;
}

/** True for this month alone. */
export function isThisMonth(period: Period, today = new Date()): boolean {
    return period.kind === "months" && period.months.length === 1 && period.months[0] === today.getMonth() + 1;
}

/** True for one month alone, this month or another. */
export function isOneMonth(period: Period): boolean {
    return period.kind === "months" && period.months.length === 1;
}

/** True when the period covers some of the month, 1 to 12. */
export function inPeriod(period: Period, month: number): boolean {
    return period.kind === "months" ? period.months.includes(month) : month >= period.from.getMonth() + 1 && month <= period.to.getMonth() + 1;
}

/** True when the months chosen follow each other without a gap. */
export function sideBySide(months: readonly number[]): boolean {
    return months.every((m, i) => i === 0 || m === months[i - 1] + 1);
}

/** The days of a period, both ends counted; for months with a gap, only the days of the months chosen. */
export function daysIn(period: Period): number {
    if (period.kind === "months" && !sideBySide(period.months)) {
        return period.months.reduce((sum, m) => {
            const first = new Date(period.from.getFullYear(), m - 1, 1);
            const end = new Date(period.from.getFullYear(), m, 0);
            const last = end > period.to ? period.to : end;
            return sum + Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
        }, 0);
    }
    return Math.round((period.to.getTime() - period.from.getTime()) / 86_400_000) + 1;
}

/** A date as a DAX literal, such as `DATE(2026, 12, 7)`. */
export function daxDate(value: Date): string {
    return `DATE(${value.getFullYear()}, ${value.getMonth() + 1}, ${value.getDate()})`;
}

/** The days from one date to another as a date filter, for a `DEFINE VAR`. */
export function daxDays(from: Date, to: Date): string {
    return `DATESBETWEEN('date'[date], ${daxDate(from)}, ${daxDate(to)})`;
}

/**
 * The period as a date filter on `'date'[date]`, for a `DEFINE VAR`: the days between its ends, or
 * for months with a gap the days of the months chosen up to its last day.
 */
export function daxPeriod(period: Period): string {
    if (period.kind === "months" && !sideBySide(period.months)) {
        return `FILTER(ALL('date'[date]), YEAR('date'[date]) = ${period.from.getFullYear()} && MONTH('date'[date]) IN { ${period.months.join(", ")} } && 'date'[date] <= ${daxDate(period.to)})`;
    }
    return daxDays(period.from, period.to);
}

/** A date as the value of an `<input type="date">`, such as `2026-12-07`. */
export function inputDate(value: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}
