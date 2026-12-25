import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "./filters";
import { priceMonthsQuery, priceQuery, stockQuery } from "./item-details";
import { wholeYear } from "./period";

const year = wholeYear(new Date(2026, 11, 7));

describe("item details", () => {
    it("reads the price of the item in the period, from Contoso's own sales", () => {
        const q = priceQuery(year, "EXAMPLE / 6 pcs", NO_FILTERS);
        expect(q).toContain("TREATAS({ \"EXAMPLE / 6 pcs\" }, 'item'[description])");
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("\"net_price_index\", [Index Net Price ex VAT Actual/Prior]");
        expect(q).toContain("\"list_price\", [List Price ex VAT Actual Year]");
        expect(q).not.toContain("Gross Margin");
        expect(q).not.toContain("Discount Share");
    });

    it("applies the filters of the page to the price", () => {
        expect(priceQuery(year, "A", { ...NO_FILTERS, partner: ["X"] })).toContain("TREATAS({ \"X\" }, customer[name])");
    });

    it("reads the net and the list price of the item by month over the 12 months up to today, whatever the period", () => {
        const q = priceMonthsQuery("A", { ...NO_FILTERS, partner: ["X"] });
        expect(q).toContain("DATESBETWEEN('date'[date], EOMONTH(TODAY(), -12) + 1, TODAY())");
        expect(q).toContain("'date'[year_month_key]");
        expect(q).toContain("\"net_price\", [Net Price ex VAT]");
        expect(q).toContain("\"list_price\", [List Price ex VAT]");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("TREATAS({ \"X\" }, customer[name])");
    });

    it("reads the stock of the item today, with no period and no data set", () => {
        const q = stockQuery('Soap "Extra"');
        expect(q).toContain("TREATAS({ \"Soap \"\"Extra\"\"\" }, 'item'[description])");
        expect(q).not.toContain("_period");
        expect(q).not.toContain("data_set");
        expect(q).toContain("\"balance_color\", [Central Store Balance Year-End Color]");
        expect(q).toContain("\"total\", [Stock Packs Total]");
        expect(q).toContain("\"total_days\", [Stock Cover Days Total]");
    });
});
