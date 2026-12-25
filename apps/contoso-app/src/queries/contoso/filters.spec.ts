import { describe, expect, it } from "vitest";

import { daxFilters, daxText, filtersItems, NO_FILTERS } from "./filters";

describe("daxText", () => {
    it("quotes a value and doubles a quote inside it", () => {
        expect(daxText('Soap "Extra" 100 ml')).toBe('"Soap ""Extra"" 100 ml"');
    });
});

describe("daxFilters", () => {
    it("gives nothing when no filter is chosen", () => {
        expect(daxFilters(NO_FILTERS)).toBe("");
    });

    it("gives one TREATAS for each chosen filter, in the order of the columns, with every value chosen", () => {
        expect(daxFilters({ ...NO_FILTERS, partner: ["Partner A"], group: ["Focus", "Other"] })).toBe(
            ",\n    TREATAS({ \"Focus\", \"Other\" }, 'item'[agent_group])" + ",\n    TREATAS({ \"Partner A\" }, customer[name])",
        );
    });

    it("keeps only the filters named", () => {
        expect(daxFilters({ ...NO_FILTERS, partner: ["Partner A"], group: ["Focus"] }, ["partner"])).toBe(
            ",\n    TREATAS({ \"Partner A\" }, customer[name])",
        );
    });
});

describe("filtersItems", () => {
    it("is true for a filter on the items and false for the partner alone", () => {
        expect(filtersItems({ ...NO_FILTERS, family: ["Dish soap"] })).toBe(true);
        expect(filtersItems({ ...NO_FILTERS, partner: ["Partner A"] })).toBe(false);
    });
});
