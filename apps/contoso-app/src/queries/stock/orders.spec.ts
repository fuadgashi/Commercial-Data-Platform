import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { distributorsQuery, figuresQuery, itemsQuery, monthsQuery } from "./orders";

const everyQuery = (filters = NO_FILTERS) => [figuresQuery(filters), figuresQuery(filters, "ITEM-1"), monthsQuery(filters), monthsQuery(filters, "ITEM-1"), distributorsQuery(filters), distributorsQuery(filters, "ITEM-1"), itemsQuery(filters)];

describe("stock orders", () => {
    it("reads the sell-out data set in every query", () => {
        for (const q of everyQuery()) expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
    });

    it("applies the filters on the items and leaves the partner filter out", () => {
        for (const q of everyQuery({ ...NO_FILTERS, group: ["Focus"], partner: ["X"] })) {
            expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
            expect(q).not.toContain("customer[name]");
        }
    });

    it("reads every figure from a measure of the model", () => {
        const figures = figuresQuery(NO_FILTERS);
        for (const m of ["Sell-out Packs Actual Year", "Sell-out Packs Prior Year YTD", "Index Sell-out Packs Actual/Prior YTD", "Sell-out Packs YTG", "Sell-out Packs Prior Year YTG", "Sell-out Packs Projected Year-End", "Sell-out Plan Packs", "Index Sell-out Packs Projected/Plan", "Products Short Central Store Count", "Products Short With Production Count"]) expect(figures).toContain(`[${m}]`);
        expect(figures).toContain("IndexDif([Sell-out Packs YTG], [Sell-out Packs Prior Year YTG])");
        for (const m of ["Sell-out Packs Actual Year", "Sell-out Packs YTG", "Sell-out Packs Prior Year", "Sell-out Plan Packs"]) expect(monthsQuery(NO_FILTERS)).toContain(`[${m}]`);
        const items = itemsQuery(NO_FILTERS);
        for (const m of ["Sell-out Packs Actual Year", "Sell-out Packs YTG", "Distributor Stock Packs", "Stock Packs Central Store", "Central Store Balance Year-End", "Stock Packs Production Store", "Stock Balance Year-End With Production", "Central Store Balance Year-End Color", "Stock Balance Year-End With Production Color"]) expect(items).toContain(`[${m}]`);
    });

    it("reads one product by its item number, quoted", () => {
        expect(monthsQuery(NO_FILTERS, "ITEM\"1")).toContain("TREATAS({ \"ITEM\"\"1\" }, 'item'[item_no])");
        expect(distributorsQuery(NO_FILTERS, "ITEM-1")).toContain("TREATAS({ \"ITEM-1\" }, 'item'[item_no])");
        expect(figuresQuery(NO_FILTERS, "ITEM-1")).toContain("TREATAS({ \"ITEM-1\" }, 'item'[item_no])");
        expect(figuresQuery(NO_FILTERS)).not.toContain("'item'[item_no]");
        expect(monthsQuery(NO_FILTERS)).not.toContain("'item'[item_no]");
        expect(distributorsQuery(NO_FILTERS)).not.toContain("'item'[item_no]");
    });
});
