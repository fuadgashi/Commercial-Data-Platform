import { describe, expect, it } from "vitest";

import { query as dayPartnersQuery } from "./day-partners";
import { itemsQuery, partnersQuery } from "./filter-choices";
import { NO_FILTERS } from "./filters";
import { monthsPeriod, thisMonth } from "./period";
import { query as daysQuery } from "./sales-days";
import { query as kpisQuery, returned } from "./sales-kpis";
import { query as monthsQuery } from "./sales-months";

const today = new Date(2026, 11, 7);
const month = thisMonth(today);
const CONTOSO = "TREATAS({ 1 }, data_set[data_set_order])";
const SELL_OUT = "TREATAS({ 2 }, data_set[data_set_order])";
const ONE_OF_EACH = { group: ["Focus"], family: ["Dish soap"], item: ["SOAP 90g"], partner: ["Litware"] };
const GROUP = "TREATAS({ \"Focus\" }, 'item'[agent_group])";
const FAMILY = "TREATAS({ \"Dish soap\" }, 'item'[product_family])";
const ITEM = "TREATAS({ \"SOAP 90g\" }, 'item'[description])";
const PARTNER = "TREATAS({ \"Litware\" }, customer[name])";

describe("every query of the sales page", () => {
    it.each([
        ["figures", kpisQuery(month, ONE_OF_EACH)],
        ["days", daysQuery(month, "day", ONE_OF_EACH)],
        ["months", monthsQuery(ONE_OF_EACH)],
        ["partners of a day", dayPartnersQuery(today, today, ONE_OF_EACH)],
    ])("reads Contoso's own sales under all four filters: %s", (_, q) => {
        for (const part of [CONTOSO, GROUP, FAMILY, ITEM, PARTNER]) expect(q).toContain(part);
        expect(q).not.toContain(SELL_OUT);
    });
});

describe("sales figures", () => {
    const q = kpisQuery(month, NO_FILTERS);

    it("reads the period up to today", () => {
        expect(q).toContain("VAR _period = DATESBETWEEN('date'[date], DATE(2026, 12, 1), DATE(2026, 12, 7))");
    });

    it("sets sales against the same days last year and the plan to date", () => {
        expect(q).toContain("\"sales_prior\", [Sales Value Prior Year YTD]");
        expect(q).toContain("\"sales_index\", [Index Sales Value Actual/Prior YTD]");
        expect(q).toContain("\"plan\", [Sales Plan YTD]");
        expect(q).toContain("\"plan_index\", [Index Sales Value Actual/Plan YTD]");
    });

    it("reads the plan and the working days of the whole of this month", () => {
        expect(q).toContain("\"plan_month\", CALCULATE([Sales Plan], _this_month)");
        expect(q).toContain("\"days_total\", CALCULATE([Working Days Total], _this_month)");
        expect(q).toContain("EOMONTH(TODAY(), 0)");
    });

    it("reads the best and the lowest month without the date filter, which would leave them blank", () => {
        for (const measure of ["Gross Margin Monthly Max", "Products Count Monthly Max", "Received Payments Monthly Max", "Invoices Count Monthly Max", "Returns Value Monthly Min"]) {
            expect(q).toContain(`CALCULATE([${measure}], REMOVEFILTERS('date'))`);
        }
    });

    it("reads the whole of last year with the whole of this year as the date filter", () => {
        for (const figure of ["Gross Profit", "Gross Margin", "Products Count", "Received Payments", "Invoices Count", "Returns Value"]) {
            expect(q).toContain(`CALCULATE([${figure} Prior Year], _this_year)`);
        }
    });

    it("shows returns, booked negative, as the amount returned, and keeps a blank a blank", () => {
        expect(returned(-120.5)).toBe(120.5);
        expect(returned(0)).toBe(0);
        expect(returned(null)).toBeNull();
    });
});

describe("sales by day", () => {
    it("lists the days with their working-day mark, or the months, each in order", () => {
        const days = daysQuery(month, "day", NO_FILTERS);
        expect(days).toContain("SUMMARIZE('date', 'date'[date], 'date'[working_day])");
        expect(days).toContain("ORDER BY 'date'[date]");
        const months = daysQuery(month, "month", NO_FILTERS);
        expect(months).toContain("SUMMARIZE('date', 'date'[month], 'date'[month_name])");
        expect(months).toContain("ORDER BY 'date'[month]");
    });

    it("keeps a day without sales in the list", () => {
        const q = daysQuery(month, "day", NO_FILTERS);
        expect(q).toContain("ADDCOLUMNS(");
        expect(q).not.toContain("ISBLANK");
    });

    it("sets each day against the same day last year and the plan to date", () => {
        const q = daysQuery(month, "day", NO_FILTERS);
        expect(q).toContain("\"prior\", [Sales Value Prior Year YTD]");
        expect(q).toContain("\"prior_index\", [Index Sales Value Actual/Prior YTD]");
        expect(q).toContain("\"plan\", [Sales Plan YTD]");
        expect(q).toContain("\"plan_index\", [Index Sales Value Actual/Plan YTD]");
    });

    it("reads only the chosen months when they do not follow each other", () => {
        expect(daysQuery(monthsPeriod([1, 3], today), "month", NO_FILTERS)).toContain("MONTH('date'[date]) IN { 1, 3 }");
    });
});

describe("sales by month", () => {
    const q = monthsQuery(NO_FILTERS);

    it("reads every month of this year in order, whatever the period", () => {
        expect(q).toContain("VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))");
        expect(q).toContain("ORDER BY 'date'[month]");
        expect(q).not.toContain("_period");
    });

    it("keeps the whole month last year apart from the same days, and compares with the same days", () => {
        expect(q).toContain("\"prior\", [Sales Value Prior Year],");
        expect(q).toContain("\"prior_days\", [Sales Value Prior Year YTD]");
        expect(q).toContain("\"sales_index\", [Index Sales Value Actual/Prior YTD]");
    });

    it("keeps the plan of the month apart from the plan to date, and compares with the plan to date", () => {
        expect(q).toContain("\"plan\", [Sales Plan],");
        expect(q).toContain("\"plan_days\", [Sales Plan YTD]");
        expect(q).toContain("\"plan_index\", [Index Sales Value Actual/Plan YTD]");
    });
});

describe("partners of a day", () => {
    const q = dayPartnersQuery(new Date(2026, 11, 3), new Date(2026, 11, 3), NO_FILTERS);

    it("reads the one day, the largest partner first", () => {
        expect(q).toContain("DATESBETWEEN('date'[date], DATE(2026, 12, 3), DATE(2026, 12, 3))");
        expect(q).toContain("ORDER BY [sales] DESC");
    });

    it("leaves out a partner without sales, who has a plan or sales last year only", () => {
        expect(q).toContain("NOT ISBLANK([sales])");
    });

    it("sets each partner against the same days last year and the plan to date", () => {
        expect(q).toContain("\"prior\", [Sales Value Prior Year YTD]");
        expect(q).toContain("\"prior_index\", [Index Sales Value Actual/Prior YTD]");
        expect(q).toContain("\"plan\", [Sales Plan YTD]");
        expect(q).toContain("\"plan_index\", [Index Sales Value Actual/Plan YTD]");
    });
});

describe("choices of the filters", () => {
    it("offers the items under the chosen partners only, so a choice of an item does not shorten its own list", () => {
        const q = itemsQuery(month, ONE_OF_EACH);
        expect(q).toContain(CONTOSO);
        expect(q).toContain(PARTNER);
        for (const own of [GROUP, FAMILY, ITEM]) expect(q).not.toContain(own);
    });

    it("offers the partners under the chosen items only", () => {
        const q = partnersQuery(month, ONE_OF_EACH);
        expect(q).toContain(CONTOSO);
        for (const other of [GROUP, FAMILY, ITEM]) expect(q).toContain(other);
        expect(q).not.toContain(PARTNER);
    });

    it("offers what the distributors sold for the sell-out, which has no customer", () => {
        const q = itemsQuery(month, ONE_OF_EACH, true);
        expect(q).toContain(SELL_OUT);
        expect(q).not.toContain(CONTOSO);
        expect(q).not.toContain("customer[");
    });
});
