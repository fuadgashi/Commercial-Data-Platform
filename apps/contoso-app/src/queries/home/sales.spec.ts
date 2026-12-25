import { describe, expect, it } from "vitest";

import { query as byMonth } from "./sales-by-month";
import { query as year } from "./sales-year";

describe("sales of the year", () => {
    it("reads this year to date and the change against the same days last year", () => {
        expect(year).toContain("\"total\", [Sales Value Actual Year]");
        expect(year).toContain("\"index\", [Index Sales Value Actual/Prior YTD]");
    });

    it("names the comparison as last year to date, with the label of the model", () => {
        expect(year).toContain("\"prior_label\", [Prior Year To Date | MeasureLabel]");
    });
});

describe("sales by month", () => {
    it("reads the months in order", () => {
        expect(byMonth).toContain("ORDER BY 'date'[month]");
    });

    it("draws the whole month last year and compares with the same days", () => {
        expect(byMonth).toContain("\"prior\", [Sales Value Prior Year],");
        expect(byMonth).toContain("\"prior_ytd\", [Sales Value Prior Year YTD]");
        expect(byMonth).toContain("\"index\", [Index Sales Value Actual/Prior YTD]");
    });
});
