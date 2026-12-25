import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "./filters";
import { wholeYear } from "./period";
import { driversQuery, kpisQuery, monthsQuery, moversQuery, tableQuery } from "./profit";

const year = wholeYear(new Date(2026, 11, 7));

describe("profit", () => {
    it("reads the calculation in the period against the same days last year, from Contoso's own sales", () => {
        const q = kpisQuery(year, NO_FILTERS);
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        for (const [name, measure] of [
            ["list", "Sales Value ex VAT"],
            ["net", "Sales Net Value"],
            ["cost", "Sales Cost"],
            ["profit", "Gross Profit"],
            ["invoice_discount", "Invoice Discount"],
            ["credit_notes", "Credit Notes"],
            ["discount", "Total Discount"],
            ["margin", "Gross Margin"],
            ["invoice_share", "Invoice Discount Share"],
            ["discount_share", "Discount Share"],
        ]) {
            expect(q).toContain(`"${name}", [${measure}],`);
            expect(q).toContain(`"${name}_prior", PrevYear([${measure}])`);
            expect(q).toContain(`"${name}_index", IndexDif([${measure}], PrevYear([${measure}]))`);
        }
    });

    it("explains the change by the five effects of the model", () => {
        const q = driversQuery(year, NO_FILTERS);
        expect(q).toContain("\"change\", [Variance Gross Profit Actual/Prior]");
        for (const effect of ["Volume", "Mix", "List Price", "Discount", "Unit Cost"]) expect(q).toContain(`[Profit Bridge ${effect}]`);
    });

    it("reads the 12 months whatever the period, this month to the same day last year", () => {
        const q = monthsQuery(NO_FILTERS);
        expect(q).toContain("YEAR('date'[date]) = YEAR(TODAY())");
        expect(q).toContain("\"margin_prior\", CALCULATE(PrevYear([Gross Margin]), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))");
        expect(q).toContain("\"margin_index\", IndexDif([Gross Margin], CALCULATE(PrevYear([Gross Margin]),");
    });

    it("reads one row per product or per partner", () => {
        expect(tableQuery("item", year, NO_FILTERS)).toContain("\"name\", 'item'[description]");
        const q = tableQuery("partner", year, NO_FILTERS);
        expect(q).toContain("\"name\", customer[name]");
        expect(q).not.toContain("'item'[description]");
        expect(q).toContain("\"margin_index\", IF([@net] > 0 && [@net_prior] > 0, [@margin_index])");
    });

    it("reads the products or the partners that moved the profit the most", () => {
        expect(moversQuery("item", year, NO_FILTERS)).toContain("VALUES('item'[description])");
        expect(moversQuery("partner", year, NO_FILTERS)).toContain("VALUES(customer[name])");
    });

    it("applies the filters of the page to every query", () => {
        const filters = { ...NO_FILTERS, group: ["Focus"] };
        for (const q of [kpisQuery(year, filters), driversQuery(year, filters), monthsQuery(filters), tableQuery("item", year, filters), moversQuery("item", year, filters)]) {
            expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
        }
    });
});
