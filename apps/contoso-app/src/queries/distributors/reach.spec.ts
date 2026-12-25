import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { wholeYear } from "../contoso/period";
import {
    bandRetailersQuery,
    bandProductsQuery,
    concentrationQuery,
    kpisQuery,
    monthsQuery,
    movedRetailersQuery,
    retailerBandsQuery,
    retailerSalesQuery,
    productBandsQuery,
    productRetailersQuery,
    productsQuery,
} from "./reach";

const year = wholeYear(new Date(2026, 11, 10));
const everyQuery = (filters = NO_FILTERS) => [
    kpisQuery(year, filters),
    retailerBandsQuery(year, filters),
    bandRetailersQuery(year, filters, 1, 2),
    movedRetailersQuery(year, filters),
    retailerSalesQuery(year, filters),
    concentrationQuery(year, filters),
    monthsQuery(filters),
    productBandsQuery(year, filters),
    bandProductsQuery(year, filters, 3),
    productsQuery(year, filters),
    productRetailersQuery(year, filters, "A-1"),
];

describe("distributors reach", () => {
    it("reads the sell-out data set and the filters on the items, never the partner", () => {
        for (const q of everyQuery({ ...NO_FILTERS, group: ["Focus"], partner: ["X"] })) {
            expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
            expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
            expect(q).not.toContain("customer[name]");
        }
    });

    it("reads the period, except the months, which show the whole of this year", () => {
        for (const q of everyQuery().filter((q) => q !== monthsQuery(NO_FILTERS))) expect(q).toContain("VAR _period =");
        expect(monthsQuery(NO_FILTERS)).not.toContain("_period");
        expect(monthsQuery(NO_FILTERS)).toContain("[Index Numeric Distribution Actual/Prior]");
    });

    it("takes the rules from the model: the bands, the concentration and the marks of the products", () => {
        expect(retailerBandsQuery(year, NO_FILTERS)).toContain("[Retailers in Band]");
        expect(bandRetailersQuery(year, NO_FILTERS, 2, 5)).toContain("CustomersInBand(2, _low, _high)");
        expect(bandRetailersQuery(year, NO_FILTERS, 2, 5)).toContain("retailer_band[sort] = 5");
        // the key of the band is text and retailer[tax_no] a whole number
        expect(bandRetailersQuery(year, NO_FILTERS, 2, 5)).toContain("retailer[tax_no], VALUE([@key])");
        expect(bandProductsQuery(year, NO_FILTERS, 1)).toContain("ProductsInReachBand(_low, _high)");
        expect(concentrationQuery(year, NO_FILTERS)).toContain("[Retailers Eighty Percent Share Actual Year]");
        const products = productsQuery(year, NO_FILTERS);
        expect(products).toContain("[Products New Actual Year]");
        expect(products).toContain("[Products Could Reach More Actual Year]");
        expect(products).toContain("[Numeric Distribution Lost Actual Year]");
        for (const q of everyQuery()) expect(q).not.toMatch(/MEDIANX|TOPN|0\.5|0\.8/);
    });

    it("reads the sales of the retailers and of the products from the measures, with the change against last year", () => {
        const retailers = retailerSalesQuery(year, NO_FILTERS);
        expect(retailers).toContain("NOT ISBLANK(sell_out[outlet_key])");
        expect(retailers).toContain("[Index Sales Value Actual/Prior YTD]");
        expect(retailers).toContain("[Products Coverage Actual Year]");
        expect(retailers).toContain("[Index Products Count Actual/Prior YTD]");
        expect(productsQuery(year, NO_FILTERS)).toContain("[Index Numeric Distribution Actual/Prior YTD]");
        const products = productsQuery(year, NO_FILTERS);
        expect(products).toContain("[Index Sales Value Actual/Prior YTD]");
        expect(products).toContain("[Sales Plan YTD]");
        expect(products).toContain("[Coverage Actual Year]");
        expect(kpisQuery(year, NO_FILTERS)).toContain("[Retailers Known]");
        expect(kpisQuery(year, NO_FILTERS)).toContain("[Products Known]");
    });

    it("quotes the chosen product", () => {
        expect(productRetailersQuery(year, NO_FILTERS, 'A"1')).toContain("TREATAS({ \"A\"\"1\" }, 'item'[item_no])");
    });
});
