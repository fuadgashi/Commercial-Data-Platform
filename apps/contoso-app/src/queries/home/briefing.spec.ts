import { describe, expect, it } from "vitest";

import { query } from "./briefing";

describe("briefing", () => {
    it("reads the payments received this year against the same days last year", () => {
        expect(query).toContain(`"payments", [Received Payments Actual Year]`);
        expect(query).toContain(`"payments_index", [Index Received Payments Actual/Prior YTD]`);
    });

    it("counts the products the model marks as running low on the distributors' sell-out, as the stock page reads them", () => {
        expect(query).toContain(`COUNTROWS(FILTER(VALUES('item'[item_no]), [Stock Status] = "low"))`);
        expect(query).toContain("TREATAS({ 2 }, data_set[data_set_order])");
    });
});
