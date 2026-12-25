import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { rowsQuery } from "./gaps";
import { figuresQuery, monthsQuery } from "./overview";

const filters = { group: ["Focus"], family: [], item: [], partner: ["Partner A"] };
const GROUP = "TREATAS({ \"Focus\" }, 'item'[agent_group])";
const PARTNER = "TREATAS({ \"Partner A\" }, customer[name])";

describe("plan", () => {
    it("reads the year against the plan in the chosen data set, with no period", () => {
        const own = figuresQuery(1, NO_FILTERS);
        expect(own).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(figuresQuery(2, NO_FILTERS)).toContain("TREATAS({ 2 }, data_set[data_set_order])");
        expect(own).not.toContain("'date'[date]");
        for (const measure of [
            "Plan Target",
            "Plan Target To Date",
            "Plan Actual Sales",
            "Plan Variance",
            "Plan Index",
            "Plan Sales Trend",
            "Plan Trend Index",
            "Plan Remaining",
            "Plan Daily Need",
            "Plan Daily Pace",
            "Plan Working Days Remaining",
            "Plan Prior Year Sales",
            "Plan Growth Actual/Prior",
            "Products with Plan Actual Year",
            "Products Under Plan Actual Year",
        ]) {
            expect(own).toContain(`[${measure}]`);
        }
    });

    it("reads the 12 months of this year against the plan to today and the whole plan", () => {
        const q = monthsQuery(2, NO_FILTERS);
        expect(q).toContain("YEAR('date'[date]) = YEAR(TODAY())");
        expect(q).toContain("\"plan\", [Sales Plan]");
        expect(q).toContain("\"index\", IndexDif([Sales Value], [Sales Plan YTD])");
        expect(q).not.toContain("distributor[distributor]");
        expect(monthsQuery(2, NO_FILTERS, { kind: "distributor", name: "Dist \"A\"" })).toContain("TREATAS({ \"Dist \"\"A\"\"\" }, distributor[distributor])");
        expect(monthsQuery(1, NO_FILTERS, { kind: "distributor", name: null })).toContain("TREATAS({ BLANK() }, distributor[distributor])");
        expect(monthsQuery(1, NO_FILTERS, { kind: "family", name: "S" })).toContain("TREATAS({ \"S\" }, 'item'[product_family])");
    });

    it("reads one row per distributor, family or product, the largest shortfall first", () => {
        expect(rowsQuery("distributor", 1, NO_FILTERS)).toContain("\"name\", distributor[distributor]");
        expect(rowsQuery("family", 1, NO_FILTERS)).toContain("\"name\", 'item'[product_family]");
        const q = rowsQuery("item", 2, NO_FILTERS);
        expect(q).toContain("\"name\", 'item'[description]");
        expect(q).toContain("\"@variance\", [Variance Sales Value Actual/Plan YTD]");
        expect(q).toContain("ORDER BY [variance] ASC");
    });

    it("applies the filters on the items and not the partner, as the plan carries no customer", () => {
        for (const q of [figuresQuery(1, filters), monthsQuery(1, filters), rowsQuery("distributor", 1, filters)]) {
            expect(q).toContain(GROUP);
            expect(q).not.toContain(PARTNER);
        }
    });
});
