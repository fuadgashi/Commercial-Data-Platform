import { describe, expect, it } from "vitest";

import { shortItemNames, splitItemName } from "@/lib/format";

import { NO_FILTERS } from "./filters";
import { bridgeQuery, kpisQuery, retailerMoversQuery, retailerQuery, salesMoversQuery, stockQuery, tableQuery, weeksSellOutQuery, yearMonthsQuery } from "./partners";
import { wholeYear } from "./period";

const year = wholeYear(new Date(2026, 11, 7));

describe("partners", () => {
    it("reads the strip over every customer in the period, from Contoso's own sales", () => {
        const q = kpisQuery(year, NO_FILTERS);
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("\"sales\", [Sales Value Actual Year]");
        expect(q).toContain("\"dso\", [DSO]");
        expect(q).toContain("\"sell_out\", [Sell-out Value Actual Year]");
        expect(q).toContain("\"sell_out_prior\", [Sell-out Value Prior Year YTD]");
        expect(q).toContain("\"sell_out_index\", IndexDif([Sell-out Value Actual Year], [Sell-out Value Prior Year YTD])");
        expect(q).toContain("\"balance_start\", [Balance At Period Start]");
        expect(q).toContain("\"balance_change\", [Balance Change]");
        expect(q).toContain("\"balance_prior\", PrevYear([Balance])");
        expect(q).toContain("\"same_days_label\", [Last Year Same Days | MeasureLabel]");
        expect(q).toContain("\"last_payment_date\", CALCULATE([Last Payment Date], DATESBETWEEN('date'[date], BLANK(), MAX('date'[date])))");
        expect(q).toContain("\"collection_rate\", [Collection Rate]");
        expect(q).toContain("\"sales_plan\", [Sales Plan YTD]");
        expect(q).not.toContain("sell_out_plan");
        expect(q).not.toContain("distributor[");
    });

    it("reads one row per customer, with the plan and last year of the sales", () => {
        const q = tableQuery(year, NO_FILTERS);
        expect(q).toContain("customer[name],\n        customer[customer_type],\n        customer[city],");
        expect(q).toContain("\"sales_plan\", [Sales Plan YTD]");
        expect(q).not.toContain("sell_out_prior");
        expect(q).not.toContain("distributor[");
        expect(q).toContain("NOT ISBLANK([sales]) || NOT ISBLANK([sell_out]) || [balance] <> 0");
        expect(q).toContain("ORDER BY [sales] DESC");
    });

    it("applies the filters of the page", () => {
        expect(tableQuery(year, { ...NO_FILTERS, group: ["Focus"] })).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("reads the payments of the 12 months of this year, whatever the period, this month to the same day last year", () => {
        const q = yearMonthsQuery(NO_FILTERS);
        expect(q).toContain("YEAR('date'[date]) = YEAR(TODAY())");
        expect(q).toContain("\"payments_prior\", CALCULATE(PrevYear([Received Payments]), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))");
    });

    it("explains the change of Contoso's own sales by packs and price", () => {
        const q = bridgeQuery(year, NO_FILTERS);
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("\"change\", [Variance Sales Value Actual/Prior]");
        expect(q).toContain("\"volume\", [Sales Volume Effect]");
        expect(q).toContain("\"price\", [Sales Price Effect]");
        expect(q).toContain("\"new\", [Numeric Distribution New Actual Year]");
    });

    it("reads the sell-out by week of this year, as the weekly chart splits the weeks", () => {
        const q = weeksSellOutQuery(NO_FILTERS);
        expect(q).toContain("SUMMARIZE('date', 'date'[month], 'date'[week_month])");
        expect(q).toContain("\"sell_out\", [Sell-out Value Actual Year]");
        expect(q).toContain("\"retailers\", CALCULATE([Numeric Distribution Actual Year], TREATAS({ 2 }, data_set[data_set_order]))");
        expect(q).toContain("\"sell_out_index\", IndexDif([Sell-out Value Actual Year], PrevYear([Sell-out Value]))");
        expect(q).toContain("ORDER BY 'date'[month], 'date'[week_month]");
    });

    it("counts the retailers of a chosen partner through its supply group, not through the customer", () => {
        for (const q of [kpisQuery(year, { ...NO_FILTERS, partner: ["Tailspin"] }), weeksSellOutQuery({ ...NO_FILTERS, partner: ["Tailspin"] })]) {
            expect(q.split("EVALUATE")[0]).toContain("VAR _groups = ");
            expect(q).toContain("\"retailers\", CALCULATE([Numeric Distribution Actual Year], TREATAS({ 2 }, data_set[data_set_order]), REMOVEFILTERS(customer), _groups)");
            expect(q).toContain("\"sell_out\", [Sell-out Value Actual Year]");
        }
    });

    it("reads the products that moved Contoso's own sales to a partner", () => {
        const q = salesMoversQuery(year, { ...NO_FILTERS, partner: ["Tailspin"] });
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order]),\n    TREATAS({ \"Tailspin\" }, customer[name])");
        expect(q).toContain("TOPN(5, FILTER(_all, [change] > 0), [change], DESC");
        expect(q).not.toContain("_groups");
    });

    it("reads the sales to the retailers of every distributor while no partner is chosen", () => {
        for (const build of [retailerQuery, retailerMoversQuery]) {
            const q = build(year, { ...NO_FILTERS, group: ["Focus"] });
            expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
            expect(q).toContain("\"value\", [Sales Value Actual Year]");
            expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order]),\n    TREATAS({ \"Focus\" }, 'item'[agent_group])");
            expect(q).not.toContain("_groups");
            expect(q).not.toContain("customer[");
        }
    });

    it("reads the sales to the retailers of a chosen distributor, with no filter on the customer around them", () => {
        for (const build of [retailerQuery, retailerMoversQuery]) {
            const q = build(year, { ...NO_FILTERS, partner: ["Tailspin"], group: ["Focus"] });
            expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order]),\n    _groups,\n    TREATAS({ \"Focus\" }, 'item'[agent_group])");
            expect(q.split("TREATAS({ \"Tailspin\" }, customer[name])")).toHaveLength(2);
        }
    });

    it("reads the number of products sold in both years and the five products that moved the most each way", () => {
        const q = retailerQuery(year, NO_FILTERS);
        expect(q).toContain("\"products\", [Products Count Actual Year]");
        expect(q).toContain("\"products_prior\", [Products Count Prior Year YTD]");
        const movers = retailerMoversQuery(year, NO_FILTERS);
        expect(movers).toContain("TOPN(5, FILTER(_all, [change] > 0), [change], DESC");
        expect(movers).toContain("TOPN(5, FILTER(_all, [change] < 0), [change], ASC");
    });

    it("leaves the pack size out of a product's name unless two names would be the same", () => {
        expect(shortItemNames(["A 500ml / 6 pcs", "B 750ml/2in1 / 3 pcs", "C"])).toEqual(["A 500ml", "B 750ml/2in1", "C"]);
        expect(shortItemNames(["A 500ml / 6 pcs", "A 500ml / 12 pcs", "B / 4 pcs"])).toEqual(["A 500ml / 6 pcs", "A 500ml / 12 pcs", "B"]);
    });

    it("splits a product's name from its variant", () => {
        expect(splitItemName("SAMPLE Plus 500ml+250ml")).toEqual({ name: "SAMPLE Plus", variant: "500ml+250ml" });
        expect(splitItemName("CITRUS C 750ml/2in1")).toEqual({ name: "CITRUS C", variant: "750ml/2in1" });
        expect(splitItemName("EXAMPLE")).toEqual({ name: "EXAMPLE", variant: "" });
    });

    it("reads the distributors' stock today as one total", () => {
        const q = stockQuery({ ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("\"value\", SUMX(VALUES('item'[item_no]), [Distributor Stock Packs] * [Card Unit Price])");
        expect(q).toContain("\"cover_days\", [Distributor Stock Cover Days]");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
        expect(q).not.toContain("supply_group");
        expect(q).not.toContain("customer[");
    });

    it("keeps the supply group of the partner chosen, with no filter on the customer around the stock", () => {
        const [define, evaluate] = stockQuery({ ...NO_FILTERS, partner: ["Tailspin \"Trade\""] }).split("EVALUATE");
        expect(define).toContain("TREATAS({ \"Tailspin \"\"Trade\"\"\" }, customer[name])");
        expect(define).toContain("distributor[customer_no]");
        expect(evaluate).toContain("_groups");
        expect(evaluate).not.toContain("customer[");
    });
});
