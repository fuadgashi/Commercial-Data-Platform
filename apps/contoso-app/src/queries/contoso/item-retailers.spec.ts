import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "./filters";
import { freshnessQuery, kpisQuery, monthsQuery, tableQuery } from "./item-retailers";
import { thisMonth } from "./period";

const month = thisMonth(new Date(2026, 11, 8));

describe("item retailers", () => {
    it("reads the sell-out, not Contoso's own sales", () => {
        for (const q of [kpisQuery(month, null, NO_FILTERS), tableQuery(month, null, NO_FILTERS), monthsQuery(null, NO_FILTERS), freshnessQuery]) {
            expect(q).toContain("TREATAS({ 2 }, data_set[data_set_order])");
        }
    });

    it("reads the retailers of the chosen item, with a quote in its name doubled, under the period", () => {
        const q = tableQuery(month, { kind: "item", name: 'Soap "Extra"' }, NO_FILTERS);
        expect(q).toContain("TREATAS({ \"Soap \"\"Extra\"\"\" }, 'item'[description])");
        expect(q).toContain("DATE(2026, 12, 1), DATE(2026, 12, 8)");
    });

    it("keeps a retailer that the model counts as new or as stopped, even without a value", () => {
        expect(tableQuery(month, null, NO_FILTERS)).toContain("NOT ISBLANK([sales]) || NOT ISBLANK([prior]) || [new] > 0 || [lost] > 0");
    });

    it("reads the last sale over every date and the months with a sale over this year", () => {
        const q = tableQuery(month, null, NO_FILTERS);
        expect(q).toContain("\"last_sale\", CALCULATE([Last Sale Date], REMOVEFILTERS('date'))");
        expect(q).toContain("\"months\", CALCULATE([Months with Sales Actual Year], _this_year)");
    });

    it("reads the packs by month from 1 January last year, whatever the period, for the chosen family", () => {
        const q = monthsQuery({ kind: "family", name: "Dish soap" }, { ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("DATE(YEAR(TODAY()) - 1, 1, 1), TODAY()");
        expect(q).toContain("TREATAS({ \"Dish soap\" }, 'item'[product_family])");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("reads every item when nothing is chosen", () => {
        expect(kpisQuery(month, null, NO_FILTERS)).not.toContain("'item'");
    });
});
