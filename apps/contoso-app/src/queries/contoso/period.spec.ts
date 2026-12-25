import { describe, expect, it } from "vitest";

import { customPeriod, daxPeriod, daysIn, inPeriod, isOneMonth, isThisMonth, isYear, monthsPeriod, thisMonth, wholeYear } from "./period";

const today = new Date(2026, 11, 8);

describe("the period of the Contoso tabs", () => {
    it("opens on this month up to today", () => {
        const p = thisMonth(today);
        expect(p.months).toEqual([12]);
        expect(p.from).toEqual(new Date(2026, 11, 1));
        expect(p.to).toEqual(today);
        expect(isThisMonth(p, today)).toBe(true);
        expect(isYear(p, today)).toBe(false);
    });

    it("keeps the months chosen in order, drops a month after this one, and falls back to this month", () => {
        expect(monthsPeriod([11, 3, 3], new Date(2026, 10, 20)).months).toEqual([3, 11]);
        expect(monthsPeriod([12], new Date(2026, 10, 20)).months).toEqual([11]);
    });

    it("counts every month up to this one as the year to date", () => {
        const p = wholeYear(today);
        expect(p.months).toHaveLength(12);
        expect(isYear(p, today)).toBe(true);
        expect(daxPeriod(p)).toBe("DATESBETWEEN('date'[date], DATE(2026, 1, 1), DATE(2026, 12, 8))");
    });

    it("filters months with a gap by their own days, up to the last day of the period", () => {
        const p = monthsPeriod([1, 3], today);
        expect(isOneMonth(p)).toBe(false);
        expect(inPeriod(p, 2)).toBe(false);
        expect(daysIn(p)).toBe(62);
        expect(daxPeriod(p)).toBe(
            "FILTER(ALL('date'[date]), YEAR('date'[date]) = 2026 && MONTH('date'[date]) IN { 1, 3 } && 'date'[date] <= DATE(2026, 3, 31))",
        );
    });

    it("keeps a range of days inside this year up to today", () => {
        const p = customPeriod(new Date(2026, 11, 20), new Date(2025, 11, 30), today);
        expect(p.from).toEqual(new Date(2026, 0, 1));
        expect(p.to).toEqual(today);
        expect(p.months).toEqual([]);
        expect(inPeriod(p, 6)).toBe(true);
    });
});
