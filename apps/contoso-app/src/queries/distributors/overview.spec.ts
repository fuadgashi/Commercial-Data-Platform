import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { wholeYear } from "../contoso/period";
import { CAUSES, filesQuery, growthQuery, salesQuery, sharedListQuery, sharedQuery, stockItemsQuery, stockQuery, weeksQuery } from "./overview";

const year = wholeYear(new Date(2026, 11, 7));
const everyQuery = (filters = NO_FILTERS) => [
    salesQuery(year, filters),
    weeksQuery(filters),
    stockQuery(filters),
    stockItemsQuery(null, filters),
    growthQuery(year, filters),
    sharedQuery(filters),
    sharedListQuery("two", filters),
];

describe("distributors overview", () => {
    it("reads the sell-out data set in every query", () => {
        for (const q of [...everyQuery(), filesQuery]) expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
    });

    it("applies the filters on the items and leaves the partner filter out", () => {
        for (const q of everyQuery({ ...NO_FILTERS, group: ["Focus"], partner: ["X"] })) {
            expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
            expect(q).not.toContain("customer[name]");
        }
    });

    it("compares the sales with last year and the plan, with a total", () => {
        const q = salesQuery(year, NO_FILTERS);
        expect(q).toContain("ROLLUPADDISSUBTOTAL(distributor[distributor], \"is_total\")");
        for (const m of ["Sales Value Actual Year", "Sales Value Prior Year YTD", "Sales Plan YTD", "Index Sales Value Actual/Plan YTD", "Sales Value Actual Year Distributor Share"]) expect(q).toContain(`[${m}]`);
    });

    it("counts the retailers with the change against last year, in the period and by week", () => {
        for (const q of [salesQuery(year, NO_FILTERS), weeksQuery(NO_FILTERS)]) {
            for (const m of ["Numeric Distribution Actual Year", "Numeric Distribution Prior Year YTD", "Index Numeric Distribution Actual/Prior YTD"]) expect(q).toContain(`[${m}]`);
        }
        expect(weeksQuery(NO_FILTERS)).toContain("'date'[week_month]");
        expect(weeksQuery(NO_FILTERS)).not.toContain("_period");
    });

    it("reads the stock today by supply group, outside the period", () => {
        expect(stockQuery(NO_FILTERS)).toContain("distributor[supply_group]");
        expect(stockQuery(NO_FILTERS)).not.toContain("_period");
        expect(stockItemsQuery("A\"B", NO_FILTERS)).toContain("TREATAS({ \"A\"\"B\" }, distributor[supply_group])");
        expect(stockItemsQuery(null, NO_FILTERS)).not.toContain("supply_group");
        expect(stockItemsQuery(null, NO_FILTERS)).toContain("'item'[item_no]");
    });

    it("takes the seven causes of the growth from the model", () => {
        const q = growthQuery(year, NO_FILTERS);
        expect(CAUSES).toHaveLength(7);
        expect(q.match(/\[Sell-out Bridge [^\]]+\]/g)).toHaveLength(7);
    });

    it("narrows the weeks and the growth to the chosen distributor", () => {
        const chosen = "TREATAS({ \"A\"\"B\" }, distributor[distributor])";
        expect(weeksQuery(NO_FILTERS, "A\"B")).toContain(chosen);
        expect(growthQuery(year, NO_FILTERS, "A\"B")).toContain(chosen);
        for (const q of [weeksQuery(NO_FILTERS), growthQuery(year, NO_FILTERS)]) expect(q).not.toContain("distributor[distributor]");
    });

    it("lists every retailer of one group", () => {
        expect(sharedListQuery("one", NO_FILTERS)).not.toContain("TOPN");
        expect(sharedListQuery("one", NO_FILTERS)).toContain("sell_out[outlet_key]");
        expect(sharedListQuery("one", NO_FILTERS)).toContain("[count] = 1");
        expect(sharedListQuery("three", NO_FILTERS)).toContain("[count] >= 3");
    });

    it("takes the verdict on a file from the model", () => {
        expect(filesQuery).toContain("[Sell-out File Complete]");
        expect(filesQuery).toContain("[Sell-out File Monthly]");
    });
});
