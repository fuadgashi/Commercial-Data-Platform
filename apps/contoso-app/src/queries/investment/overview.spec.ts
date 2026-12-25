import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import {
    kindsQuery,
    kpisQuery,
    LINES_LIMIT,
    linesQuery,
    monthsQuery,
    partnersQuery,
} from "./overview";
import { wholeYear } from "../contoso/period";

const year = wholeYear(new Date(2026, 11, 7));
const OWN_SALES = "TREATAS({ 1 }, data_set[data_set_order])";
const filters = { group: ["Focus"], family: [], item: [], partner: ["Partner \"A\""] };
const GROUP = "TREATAS({ \"Focus\" }, 'item'[agent_group])";
const PARTNER = "TREATAS({ \"Partner \"\"A\"\"\" }, customer[name])";

describe("investment overview", () => {
    it("reads the investment and its two parts in the period against the same days last year, from Contoso's own sales", () => {
        const q = kpisQuery(year, NO_FILTERS);
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
        expect(q).toContain(OWN_SALES);
        for (const [name, measure] of [
            ["total", "Total Discount"],
            ["invoice", "Invoice Discount"],
            ["credit", "Credit Notes"],
            ["share", "Discount Share"],
            ["invoice_share", "Invoice Discount Share"],
        ]) {
            expect(q).toContain(`"${name}", [${measure}],`);
            expect(q).toContain(`"${name}_prior", PrevYear([${measure}])`);
            expect(q).toContain(`"${name}_index", IndexDif([${measure}], PrevYear([${measure}]))`);
        }
    });

    it("reads the 12 months whatever the period, this month to the same day last year", () => {
        const q = monthsQuery(NO_FILTERS);
        expect(q).toContain("YEAR('date'[date]) = YEAR(TODAY())");
        expect(q).toContain("\"total_prior\", CALCULATE(PrevYear([Total Discount]), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))");
        expect(q).toContain("\"share\", [Discount Share]");
    });

    it("reads one row per partner, the largest investment first", () => {
        const q = partnersQuery(year, NO_FILTERS);
        expect(q).toContain("\"name\", customer[name]");
        expect(q).toContain("\"@share_index\", IndexDif([Discount Share], PrevYear([Discount Share]))");
        expect(q).toContain("ORDER BY [total] DESC");
    });

    it("reads the credit notes by kind and their lines with the partner filter only, as a credit note carries no product", () => {
        for (const q of [kindsQuery(year, filters), linesQuery(year, filters, null)]) {
            expect(q).toContain(PARTNER);
            expect(q).not.toContain(GROUP);
        }
        expect(kindsQuery(year, NO_FILTERS)).toContain("\"amount\", [Credit Notes]");
    });

    it("lists the lines of one kind, one more than the panel shows", () => {
        const q = linesQuery(year, NO_FILTERS, "Commercial activities");
        expect(q).toContain(`TOPN(\n    ${LINES_LIMIT + 1},`);
        expect(q).toContain("TREATAS({ \"Commercial activities\" }, credit_kind[credit_kind])");
        expect(linesQuery(year, NO_FILTERS, null)).not.toContain("credit_kind[credit_kind])");
    });

    it("applies every filter of the page to the figures, the months and the partners", () => {
        for (const q of [kpisQuery(year, filters), monthsQuery(filters), partnersQuery(year, filters)]) {
            expect(q).toContain(GROUP);
            expect(q).toContain(PARTNER);
        }
    });
});
