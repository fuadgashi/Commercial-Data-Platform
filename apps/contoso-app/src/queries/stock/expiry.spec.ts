import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { bandsQuery, lotsQuery, storesQuery } from "./expiry";

const everyQuery = (filters = NO_FILTERS) => [bandsQuery(filters), storesQuery(filters), lotsQuery(filters)];

describe("stock expiry", () => {
    it("reads every figure and the status of the date from a measure of the model", () => {
        for (const q of everyQuery()) for (const m of ["Stock Lot Packs", "Stock Lot Value", "Stock Lot Expiry Color"]) expect(q).toContain(`[${m}]`);
    });

    it("applies the filters on the items between the columns and the figures, and leaves the partner filter out", () => {
        for (const q of everyQuery({ ...NO_FILTERS, group: ["Focus"], item: ["A \"B\""], partner: ["X"] })) {
            expect(q).toMatch(/,\n {4}TREATAS\(\{ "Focus" \}, 'item'\[agent_group\]\),\n {4}TREATAS\(\{ "A ""B""" \}, 'item'\[description\]\),\n {4}"packs"/);
            expect(q).not.toContain("customer[name]");
        }
    });

    it("writes no empty argument without a filter", () => {
        for (const q of everyQuery()) {
            expect(q).not.toContain("TREATAS");
            expect(q).not.toMatch(/,\s*,/);
        }
    });

    it("reads each lot once per store and date, the earliest date first", () => {
        const q = lotsQuery(NO_FILTERS);
        for (const c of ["'item'[item_no]", "store_stock_lot[store]", "store_stock_lot[lot]", "store_stock_lot[expiry_date]"]) expect(q).toContain(c);
        expect(q).toContain("ORDER BY store_stock_lot[expiry_date]");
    });

    it("reads the total of a store from the model", () => {
        expect(storesQuery(NO_FILTERS)).toContain('ROLLUPADDISSUBTOTAL(expiry_band[expiry_band_no], "is_store")');
    });
});
