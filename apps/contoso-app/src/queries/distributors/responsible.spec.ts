import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { wholeYear } from "../contoso/period";
import { groupProductsQuery, groupsQuery, peopleOfPlaceQuery, peopleQuery, placeRetailersQuery, placeReachQuery, placesQuery, weeksQuery, type Team } from "./responsible";

const year = wholeYear(new Date(2026, 11, 10));
const TEAMS: Team[] = ["agent", "fieldrep"];
const everyQuery = (team: Team, filters = NO_FILTERS) => [
    peopleQuery(team, year, filters),
    weeksQuery(team, filters, null),
    placesQuery(team, year, filters),
    groupsQuery(team, year, filters, null),
    placeReachQuery(team, "Northport", year, filters),
    groupProductsQuery(team, year, filters, null, "Focus"),
    placeRetailersQuery(team, "Northport", year, filters),
];

describe("distributors responsible", () => {
    it("reads the sell-out data set and the filters on the items, never the partner", () => {
        for (const team of TEAMS) {
            for (const q of everyQuery(team, { ...NO_FILTERS, group: ["Focus"], partner: ["X"] })) {
                expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
                expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
                expect(q).not.toContain("customer[name]");
            }
        }
    });

    it("reads the agents by place and the representatives by their own place, never both in one query", () => {
        for (const q of everyQuery("agent")) expect(q).not.toContain("fieldrep_place");
        for (const q of everyQuery("fieldrep")) expect(q).not.toContain("place[agent]");
    });

    it("keeps the representatives' rows only, and the agents' whole sell-out in their total", () => {
        expect(peopleQuery("fieldrep", year, NO_FILTERS)).toContain("NOT ISBLANK(fieldrep_place[fieldrep])");
        expect(peopleQuery("agent", year, NO_FILTERS)).not.toContain("NOT ISBLANK(place[agent])");
        expect(placesQuery("agent", year, NO_FILTERS)).toContain("NOT ISBLANK(place[agent])");
    });

    it("chooses one person or one place by its value, quotes doubled", () => {
        expect(weeksQuery("agent", NO_FILTERS, "R\"1")).toContain("TREATAS({ \"R\"\"1\" }, place[agent])");
        expect(placeRetailersQuery("fieldrep", "Northport", year, NO_FILTERS)).toContain("TREATAS({ \"Northport\" }, fieldrep_place[place])");
        expect(peopleOfPlaceQuery("Northport")).toContain("TREATAS({ \"Northport\" }, fieldrep_place[place])");
    });

    it("splits the sales by the product group of the team, of everyone or of one person", () => {
        expect(groupsQuery("agent", year, NO_FILTERS, null)).toContain("'item'[agent_group]");
        expect(groupsQuery("fieldrep", year, NO_FILTERS, null)).toContain("'item'[fieldrep_group]");
        expect(groupsQuery("agent", year, NO_FILTERS, "AG1")).toContain("TREATAS({ \"AG1\" }, place[agent])");
        for (const m of ["Sales Plan YTD", "Index Sales Value Actual/Plan YTD", "Sales Value Prior Year YTD"]) expect(groupsQuery("agent", year, NO_FILTERS, null)).toContain(`[${m}]`);
    });

    it("opens a group into its products, of the group of the team", () => {
        expect(groupProductsQuery("agent", year, NO_FILTERS, "AG1", "Standard \"X\"")).toContain("TREATAS({ \"Standard \"\"X\"\"\" }, 'item'[agent_group])");
        expect(groupProductsQuery("fieldrep", year, NO_FILTERS, null, "Focus")).toContain("TREATAS({ \"Focus\" }, 'item'[fieldrep_group])");
    });

    it("reads the reach of each product in a place, the widest first, with its sales against last year", () => {
        const q = placeReachQuery("agent", "Northport", year, NO_FILTERS);
        expect(q).toContain("[Numeric Distribution Share Actual Year]");
        expect(q).toContain("ORDER BY [reach] DESC");
        expect(q).toContain("[Index Sales Value Actual/Prior YTD]");
    });

    it("reads the share of the products sold in a place that each retailer bought", () => {
        const q = placeRetailersQuery("agent", "Northport", year, NO_FILTERS);
        expect(q).toContain("VAR _place_products = CALCULATE([Products Count Actual Year], _period,");
        expect(q).toContain("DIVIDE([Products Count Actual Year], _place_products)");
        expect(q).toContain("ORDER BY [product_share] DESC");
    });

    it("compares each place with the plan and last year, in percent and in euro", () => {
        const q = placesQuery("agent", year, NO_FILTERS);
        for (const m of ["Index Sales Value Actual/Plan YTD", "Index Sales Value Actual/Prior YTD", "Variance Sales Value Actual/Plan YTD", "Variance Sales Value Actual/Prior YTD", "Numeric Distribution New Actual Year", "Numeric Distribution Lost Actual Year", "Products Count Prior Year YTD", "Index Products Count Actual/Prior YTD"]) expect(q).toContain(`[${m}]`);
    });
});

describe("the product group chosen on the page", () => {
    const chosen = { ...NO_FILTERS, teamGroup: "Focus" };
    it("narrows the people, the weeks, the places and the side panel to the group of the team", () => {
        for (const q of [peopleQuery("agent", year, chosen), weeksQuery("agent", chosen, null), placesQuery("agent", year, chosen), placeReachQuery("agent", "Northport", year, chosen), placeRetailersQuery("agent", "Northport", year, chosen)])
            expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
        expect(placesQuery("fieldrep", year, chosen)).toContain("TREATAS({ \"Focus\" }, 'item'[fieldrep_group])");
    });
    it("leaves every group in the table of the groups", () => {
        expect(groupsQuery("agent", year, chosen, null)).not.toContain("TREATAS({ \"Focus\" }");
    });
    it("narrows the page to a chosen product of the group as well", () => {
        const item = { ...chosen, teamItem: "A-1" };
        for (const q of [peopleQuery("agent", year, item), weeksQuery("agent", item, null), placesQuery("agent", year, item), placeReachQuery("agent", "Northport", year, item), placeRetailersQuery("agent", "Northport", year, item)])
            expect(q).toContain("TREATAS({ \"A-1\" }, 'item'[item_no])");
        expect(groupProductsQuery("agent", year, item, null, "Focus")).not.toContain("TREATAS({ \"A-1\" }");
    });
    it("adds nothing when no group is chosen", () => {
        expect(placesQuery("agent", year, NO_FILTERS)).not.toContain("_group])");
    });
});

describe("the sales in packs", () => {
    const packs = { ...NO_FILTERS, unit: "packs" as const };
    it("reads packs, the plan in packs and the same days last year in packs on every part of the page", () => {
        for (const q of [peopleQuery("agent", year, packs), placesQuery("agent", year, packs), groupsQuery("agent", year, packs, null), groupProductsQuery("agent", year, packs, null, "Focus"), placeReachQuery("agent", "Northport", year, packs), placeRetailersQuery("agent", "Northport", year, packs), weeksQuery("agent", packs, null)]) {
            expect(q).toContain("[Sales Quantity Actual Year]");
            expect(q).toContain("[Sales Quantity Prior Year YTD]");
            expect(q).not.toContain('"sales", [Sales Value Actual Year]');
        }
        for (const q of [peopleQuery("agent", year, packs), placesQuery("agent", year, packs), groupsQuery("agent", year, packs, null), weeksQuery("agent", packs, null)])
            expect(q).toContain("[Sales Plan Quantity YTD]");
        expect(placesQuery("agent", year, packs)).toContain("ValueVariance([Sales Quantity Actual Year]");
    });
    it("reads euro when no unit is chosen", () => {
        expect(placesQuery("agent", year, NO_FILTERS)).toContain('"sales", [Sales Value Actual Year]');
        expect(placesQuery("agent", year, NO_FILTERS)).toContain("[Variance Sales Value Actual/Plan YTD]");
    });
});
