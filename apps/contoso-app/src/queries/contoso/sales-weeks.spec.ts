import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "./filters";
import { query } from "./sales-weeks";

describe("sales weeks", () => {
    it("reads each week of each month of this year, in order", () => {
        const q = query(NO_FILTERS);
        expect(q).toContain("SUMMARIZE('date', 'date'[month], 'date'[month_name], 'date'[week_month])");
        expect(q).toContain("DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31)");
        expect(q).toContain("ORDER BY 'date'[month], 'date'[week_month]");
    });

    it("reads the sales, last year and the plan, whole and up to today", () => {
        const q = query(NO_FILTERS);
        for (const m of ["[Sales Value Actual Year]", "[Sales Value Prior Year]", "[Sales Value Prior Year YTD]", "[Sales Plan]", "[Sales Plan YTD]"]) {
            expect(q).toContain(m);
        }
    });

    it("reads Contoso's own sales under the filters of the page", () => {
        const q = query({ ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("reads the weeks of the chosen item, and the quantity", () => {
        const q = query(NO_FILTERS, { kind: "item", name: "SOAP 90g" });
        expect(q).toContain("TREATAS({ \"SOAP 90g\" }, 'item'[description])");
        expect(q).toContain("\"packs_prior_days\", [Sales Quantity Prior Year YTD]");
        expect(q).toContain("\"packs_plan_days\", [Sales Plan Quantity YTD]");
        expect(query(NO_FILTERS)).not.toContain("'item'[description]");
    });
});
