import { describe, expect, it } from "vitest";

import { NO_FILTERS } from "../contoso/filters";
import { wholeYear } from "../contoso/period";
import { distributorsQuery, figuresQuery, monthsQuery, rowsQuery, stepsQuery } from "./promotions";

const year = wholeYear(new Date(2026, 11, 7));
const filters = { group: ["Focus"], family: [], item: [], partner: ["Partner A"] };
const GROUP = "TREATAS({ \"Focus\" }, 'item'[agent_group])";
const PARTNER = "TREATAS({ \"Partner A\" }, customer[name])";

describe("investment promotions", () => {
    it("reads the calculated and the paid discount of the period with the difference", () => {
        const q = figuresQuery(year, NO_FILTERS);
        expect(q).toContain("DATE(2026, 1, 1), DATE(2026, 12, 7)");
        for (const measure of [
            "Promotion Sales",
            "Promotion Sales Share",
            "Promotion Discount Calculated",
            "Promotion Discount Calculated Rate",
            "Promotion Discount Paid",
            "Promotion Discount Paid Rate",
            "Variance Promotion Discount Paid/Calculated",
            "Index Promotion Discount Paid/Calculated",
        ]) {
            expect(q).toContain(`[${measure}]`);
        }
    });

    it("reads the months of this year up to today", () => {
        expect(monthsQuery(NO_FILTERS)).toContain("YEAR('date'[date]) = YEAR(TODAY()) && 'date'[date] <= TODAY()");
    });

    it("sets the two discounts side by side for each distributor, the largest difference first", () => {
        const q = distributorsQuery(year, NO_FILTERS);
        expect(q).toContain("distributor[distributor],");
        expect(q).toContain("ORDER BY ABS([variance]) DESC");
    });

    it("reads one row per retailer with its share, or per product without one", () => {
        const retailers = rowsQuery("retailer", year, NO_FILTERS);
        expect(retailers).toContain("\"name\", retailer[name]");
        expect(retailers).toContain("\"@share\", [Promotion Discount Calculated Share]");
        const items = rowsQuery("item", year, NO_FILTERS);
        expect(items).toContain("\"name\", 'item'[description]");
        expect(items).toContain("\"share\", BLANK()");
        expect(items).not.toContain("Promotion Discount Calculated Share");
    });

    it("reads the promotions that run on a day of the period from both of their ends", () => {
        const q = stepsQuery(year, NO_FILTERS);
        expect(q).toContain("promotion[start_date] <= DATE(2026, 12, 7) && promotion[end_date] >= DATE(2026, 1, 1)");
        expect(q).not.toContain("DATESBETWEEN");
    });

    it("applies the filters on the items and not the partner", () => {
        for (const q of [figuresQuery(year, filters), monthsQuery(filters), distributorsQuery(year, filters), rowsQuery("retailer", year, filters), stepsQuery(year, filters)]) {
            expect(q).toContain(GROUP);
            expect(q).not.toContain(PARTNER);
        }
    });
});
