import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "./filters";
import { query as partnersQuery } from "./item-partners";
import { query as kpisQuery } from "./items-kpis";
import { query as tableQuery } from "./items-table";
import { wholeYear } from "./period";

const year = wholeYear(new Date(2026, 11, 7));

describe("items table", () => {
    it("rolls the items up into their product family and the total, for the period", () => {
        const q = tableQuery(year, NO_FILTERS);
        expect(q).toContain("ROLLUPADDISSUBTOTAL('item'[product_family], \"is_family\", 'item'[description], \"is_item\")");
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
    });

    it("reads the plan of the whole year with this year as the date filter", () => {
        expect(tableQuery(year, NO_FILTERS)).toContain("\"plan_year\", CALCULATE([Sales Plan], _this_year)");
    });

    it("reads the quantity of this year, of the same days last year and of the plan, with the changes", () => {
        const q = tableQuery(year, NO_FILTERS);
        expect(q).toContain("\"packs\", [Sales Quantity Actual Year]");
        expect(q).toContain("\"packs_prior\", [Sales Quantity Prior Year YTD]");
        expect(q).toContain("\"packs_prior_index\", [Index Sales Quantity Actual/Prior YTD]");
        expect(q).toContain("\"packs_plan_index\", IndexDif(");
        expect(q).not.toContain("Projected");
    });

    it("applies the filters of the page", () => {
        expect(tableQuery(year, { ...NO_FILTERS, group: ["Focus"] })).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });
});

describe("item partners", () => {
    it("reads the partners of the chosen item, with a quote in its name doubled", () => {
        expect(partnersQuery(year, { kind: "item", name: 'Soap "Extra"' }, NO_FILTERS)).toContain("TREATAS({ \"Soap \"\"Extra\"\"\" }, 'item'[description])");
    });

    it("reads the partners of the chosen product family", () => {
        expect(partnersQuery(year, { kind: "family", name: "Dish soap" }, NO_FILTERS)).toContain("TREATAS({ \"Dish soap\" }, 'item'[product_family])");
    });

    it("reads the partners of every item when nothing is chosen", () => {
        expect(partnersQuery(year, null, NO_FILTERS)).not.toContain("'item'");
    });
});

describe("items figures", () => {
    it("reads the sales of the chosen family only, in value and in quantity", () => {
        const q = kpisQuery(year, NO_FILTERS, { kind: "family", name: "Dish soap" });
        expect(q).toContain("\"sales\", CALCULATE([Sales Value Actual Year], TREATAS({ \"Dish soap\" }, 'item'[product_family]))");
        expect(q).toContain("\"packs\", CALCULATE([Sales Quantity Actual Year], TREATAS({ \"Dish soap\" }, 'item'[product_family]))");
        expect(q).toContain("\"products\", [Products Count Actual Year]");
    });

    it("reads every item when nothing is chosen", () => {
        expect(kpisQuery(year, NO_FILTERS)).toContain("\"sales\", [Sales Value Actual Year]");
    });
});

describe("item partners in quantity", () => {
    it("reads the quantity of last year and of the plan", () => {
        const q = partnersQuery(year, null, NO_FILTERS);
        expect(q).toContain("\"packs_prior\", [Sales Quantity Prior Year YTD]");
        expect(q).toContain("\"packs_plan\", [Sales Plan Quantity YTD]");
    });
});
