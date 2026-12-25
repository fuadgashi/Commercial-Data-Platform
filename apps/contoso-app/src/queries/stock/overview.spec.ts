import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { itemsQuery, placeItemsQuery, placesQuery, totalsQuery } from "./overview";

const everyQuery = (filters = NO_FILTERS) => [totalsQuery(filters), totalsQuery(filters, "ITEM-1"), placesQuery(filters), placesQuery(filters, "ITEM-1"), placeItemsQuery(filters, 2), itemsQuery(filters)];

describe("stock overview", () => {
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
        const totals = totalsQuery(NO_FILTERS);
        for (const m of ["Stock Packs Total", "Stock Cover Days Total", "Stock Packs Central Store", "Stock Value Central Store", "Stock Cover Days Central Store", "Distributor Stock Packs", "Distributor Stock Cover Days", "Stock Packs Production Store", "Stock Value Production Store", "Sell-out Packs per Day"]) expect(totals).toContain(`[${m}]`);
        const items = itemsQuery(NO_FILTERS);
        for (const m of ["Stock Packs Central Store", "Distributor Stock Packs", "Stock Packs Total", "Sell-out Packs per Day", "Stock Cover Days Total", "Stock Packs Production Store", "Stock Status"]) expect(items).toContain(`[${m}]`);
        for (const m of ["Stock Place Packs", "Stock Place Cover Days"]) expect(placesQuery(NO_FILTERS)).toContain(`[${m}]`);
    });

    it("keeps every place, also a supply group that sends no count", () => {
        const q = placesQuery(NO_FILTERS);
        expect(q).toContain("SUMMARIZE(stock_place, stock_place[sort], stock_place[place], stock_place[supply_group])");
        expect(q).not.toContain("SUMMARIZECOLUMNS");
    });

    it("reads the products of one place through the place measures, and only a whole number as the place", () => {
        const q = placeItemsQuery(NO_FILTERS, 3);
        expect(q).toContain("TREATAS({ 3 }, stock_place[sort])");
        for (const m of ["Stock Place Packs", "Stock Place Cover Days"]) expect(q).toContain(`[${m}]`);
        expect(() => placeItemsQuery(NO_FILTERS, 1.5)).toThrow();
    });

    it("reads one product by its item number, quoted", () => {
        expect(placesQuery(NO_FILTERS, "ITEM\"1")).toContain("TREATAS({ \"ITEM\"\"1\" }, 'item'[item_no])");
        expect(placesQuery(NO_FILTERS)).not.toContain("'item'[item_no]");
        expect(totalsQuery(NO_FILTERS, "ITEM-1")).toContain("TREATAS({ \"ITEM-1\" }, 'item'[item_no])");
        expect(totalsQuery(NO_FILTERS)).not.toContain("'item'[item_no]");
    });
});
