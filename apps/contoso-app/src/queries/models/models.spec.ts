import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { groupsQuery, membersQuery, weeksQuery } from "./groups";
import { axesQuery, productsQuery, quadrantsQuery } from "./portfolio";

const filters = { group: ["Focus"], family: [], item: [], partner: ["Partner A"] };
const GROUP = "TREATAS({ \"Focus\" }, 'item'[agent_group])";
const PARTNER = "TREATAS({ \"Partner A\" }, customer[name])";

describe("models", () => {
    it("reads the matrix on Contoso's own sales, with every filter of Contoso", () => {
        for (const q of [quadrantsQuery(filters), axesQuery(filters), productsQuery(filters)]) {
            expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
            expect(q).toContain(GROUP);
            expect(q).toContain(PARTNER);
        }
    });

    it("groups the matrix by the model's quadrants and keeps only the products on it", () => {
        const q = quadrantsQuery(NO_FILTERS);
        expect(q).toContain("bcg_quadrant[sort]");
        expect(q).toContain("REMOVEFILTERS(bcg_quadrant)");
        expect(q).toContain("MEASURE 'measure'[Quadrant Sales]");
        const products = productsQuery(NO_FILTERS);
        for (const m of ["BCG Product Quadrant", "BCG Product Relative Share", "BCG Product Growth", "BCG Product Growth Axis", "BCG Sales Actual Year", "BCG Sales Prior Year YTD"]) {
            expect(products).toContain(`[${m}]`);
        }
        expect(products).toContain("NOT ISBLANK([@quadrant])");
        expect(axesQuery(NO_FILTERS)).toContain("[BCG Product Share Axis Max]");
    });

    it("reads the groups on the sell-out, with the filters on the items and not the partner", () => {
        for (const q of [groupsQuery("item", filters), weeksQuery("retailer", filters), membersQuery("item", filters)]) {
            expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
            expect(q).toContain(GROUP);
            expect(q).not.toContain(PARTNER);
        }
    });

    it("reads the sell-out of each week alone, in the last twelve whole months", () => {
        for (const kind of ["item", "retailer"] as const) {
            const q = weeksQuery(kind, NO_FILTERS);
            expect(q).toContain("\"sales\", [Sales Value]");
            expect(q).toContain("DATESBETWEEN('date'[date], EOMONTH(TODAY(), -13) + 1, EOMONTH(TODAY(), -1))");
            expect(q).not.toContain("[Sales Value Twelve Months]");
        }
    });

    it("reads each member's part of the sell-out and of the presence, its growth this year and its last sale", () => {
        for (const kind of ["item", "retailer"] as const) {
            const q = membersQuery(kind, NO_FILTERS);
            expect(q).toContain(`"sales_share", DIVIDE([@sales], _sales)`);
            expect(q).toContain(`"presence_share", DIVIDE([@presence], _presence)`);
            expect(q).toContain("[Index Sales Value Actual/Prior YTD]");
            expect(q).toContain("[Last Sale Date]");
            expect(q).toContain("[Days Since Last Sale]");
            expect(q).toMatch(/VAR _sales = CALCULATE\(\[Sales Value Twelve Months\], TREATAS\(\{ 2 \}, data_set\[data_set_order\]\)/);
        }
    });

    it("reads a product's presence as its retailers and a retailer's as its products", () => {
        expect(groupsQuery("item", NO_FILTERS)).toContain("'item'[cluster]");
        expect(groupsQuery("item", NO_FILTERS)).toContain("\"@presence\", [Numeric Distribution Twelve Months]");
        expect(groupsQuery("retailer", NO_FILTERS)).toContain("\"@presence\", [Products Count Twelve Months]");
        expect(membersQuery("retailer", NO_FILTERS)).toContain("\"name\", retailer[name]");
        expect(weeksQuery("item", NO_FILTERS)).toContain("'date'[week_start]");
    });
});
