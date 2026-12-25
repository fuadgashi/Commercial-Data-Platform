import { describe, expect, it } from "vitest";
import {
    buildQuery, buildValuesQuery, chatCatalogue, filterClause, QueryError, quoteName, quoteTable, shapeRows, textLiteral, valueFormat,
} from "./dax-builder";
import { chatQuestions } from "./chat-questions.fixture";
import { runChatTool } from "./chat-tools";

const clause = (column: string, operator: string, values: unknown[]) => filterClause(chatCatalogue, { column, operator, values });

/**
 * Business rule: a chat query only chooses measures, columns, filters, rows and order, so it never holds
 * MEASURE, CALCULATE, DIVIDE, FORMAT or an aggregation function (docs/app.md, Calculations). Text literals are
 * taken out first, so a filter value that spells a function name does not count.
 */
const BANNED = /\bMEASURE\b|\b(CALCULATE|CALCULATETABLE|DIVIDE|FORMAT|SUM|SUMX|COUNT|COUNTA|COUNTAX|COUNTX|COUNTROWS|COUNTBLANK|DISTINCTCOUNT|DISTINCTCOUNTNOBLANK|AVERAGE|AVERAGEA|AVERAGEX|MIN|MINA|MINX|MAX|MAXA|MAXX|PRODUCT|PRODUCTX|MEDIAN|MEDIANX|PERCENTILE\.INC|PERCENTILE\.EXC|ADDCOLUMNS|ROW|GROUPBY)\s*\(/i;
function banned(dax: string): RegExpExecArray | null {
    return BANNED.exec(dax.replace(/"(?:[^"]|"")*"/g, '""'));
}

describe("quoting", () => {
    it("doubles the quote characters", () => {
        expect(quoteTable("O'Hare")).toBe("'O''Hare'");
        expect(quoteName("a]b")).toBe("[a]]b]");
        expect(textLiteral('say "hi"')).toBe('"say ""hi"""');
    });
});

describe("catalogue", () => {
    it("gives every measure a description", () => {
        expect(chatCatalogue.data.measures.filter((measure) => !measure.description).map((measure) => measure.name)).toEqual([]);
    });

    it("offers no table of the security, the labels, the HTML or the switches of the visuals", () => {
        const tables = new Set(chatCatalogue.data.columns.map((column) => column.table));
        for (const table of ["security", "labels", "label_measures", "html", "value_quantity", "week_compare", "year_compare", "year_plan_compare", "payment_metric"]) {
            expect(tables.has(table)).toBe(false);
        }
        expect(chatCatalogue.measures.size).toBeGreaterThan(0);
        expect([...chatCatalogue.measures.keys()].some((name) => /security/i.test(name))).toBe(false);
    });

    it("offers no measure that answers only under a switch of a visual, and no name of a month or a day", () => {
        expect([...chatCatalogue.measures.keys()].filter((name) => /^Payment Metric /.test(name) || name === "Month Name Localized" || name === "Day Name")).toEqual([]);
    });
});

describe("buildQuery", () => {
    it("writes a grouped query with filters", () => {
        const { dax, plan } = buildQuery(chatCatalogue, {
            measures: ["Sales Value", "Sales Quantity"],
            groupBy: ["customer[city]"],
            filters: [
                { column: "customer[city]", operator: "in", values: ["Northport", "Eastvale"] },
                { column: "date[date]", operator: "between", values: ["2026-01-01", "2026-10-31"] },
            ],
            topN: 10,
        });
        expect(dax).toBe(
            "DEFINE\n" +
            "    VAR __data =\n" +
            "        SUMMARIZECOLUMNS (\n" +
            "            'customer'[city],\n" +
            "            TREATAS ( { \"Northport\", \"Eastvale\" }, 'customer'[city] ),\n" +
            "            FILTER ( ALL ( 'date'[date] ), 'date'[date] >= DATE ( 2026, 1, 1 ) && 'date'[date] <= DATE ( 2026, 10, 31 ) ),\n" +
            "            \"__m1\", [Sales Value],\n" +
            "            \"__m2\", [Sales Quantity]\n" +
            "        )\n" +
            "EVALUATE\n" +
            "    TOPN ( 11, __data, [__m1], DESC )",
        );
        expect(plan.limit).toBe(10);
        expect(plan.rename).toEqual({ "[__m1]": "Sales Value", "[__m2]": "Sales Quantity" });
    });

    it("writes a total without group-by columns", () => {
        const { dax } = buildQuery(chatCatalogue, { measures: ["Sales Value"] });
        expect(dax).toContain('"__m1", [Sales Value]');
        expect(dax).toContain("TOPN ( 501, __data, [__m1], DESC )");
    });

    it("sorts by a column in ascending order", () => {
        const { dax, plan } = buildQuery(chatCatalogue, {
            measures: ["Sales Value"], groupBy: ["date[year]"], sortBy: "date[year]", sortDirection: "ascending",
        });
        expect(dax).toContain("TOPN ( 501, __data, 'date'[year], ASC )");
        expect(plan.sortKey).toBe("date[year]");
    });

    it("types the values of every operator", () => {
        expect(clause("date[year]", "at_least", [2025])).toBe("FILTER ( ALL ( 'date'[year] ), 'date'[year] >= 2025 )");
        expect(clause("promotion[discount]", "at_most", ["0.25"])).toBe("FILTER ( ALL ( 'promotion'[discount] ), 'promotion'[discount] <= 0.25 )");
        expect(clause("item[cluster]", "not_in", ["A"])).toBe("FILTER ( ALL ( 'item'[cluster] ), NOT ( 'item'[cluster] IN { \"A\" } ) )");
        expect(clause("customer[name]", "equals", ['"); EVALUATE ROW("x", 1) //'])).toBe(
            "TREATAS ( { \"\"\"); EVALUATE ROW(\"\"x\"\", 1) //\" }, 'customer'[name] )",
        );
    });

    it.each([
        ["an unknown measure", { measures: ["Profit Forecast"] }],
        ["a measure written as DAX", { measures: ["SUM ( sell_in[value] )"] }],
        ["no measure", { measures: [] }],
        ["a repeated measure", { measures: ["Sales Value", "Sales Value"] }],
        ["an unknown column", { measures: ["Sales Value"], groupBy: ["sell_in[value]"] }],
        ["a column of a left-out table", { measures: ["Sales Value"], groupBy: ["year_compare[year_compare]"] }],
        ["a sort outside the query", { measures: ["Sales Value"], sortBy: "customer[name]" }],
        ["a top N out of range", { measures: ["Sales Value"], topN: 501 }],
        ["an unknown operator", { measures: ["Sales Value"], filters: [{ column: "date[year]", operator: "like", values: [1] }] }],
        ["a text value for a whole number", { measures: ["Sales Value"], filters: [{ column: "date[year]", operator: "equals", values: ["2026 OR 1=1"] }] }],
        ["a date that does not exist", { measures: ["Sales Value"], filters: [{ column: "date[date]", operator: "equals", values: ["2026-02-30"] }] }],
        ["a between in the wrong order", { measures: ["Sales Value"], filters: [{ column: "date[year]", operator: "between", values: [2026, 2025] }] }],
        ["equals with two values", { measures: ["Sales Value"], filters: [{ column: "date[year]", operator: "equals", values: [2025, 2026] }] }],
        ["two calculation groups", { measures: ["Sales Value"], groupBy: ["period_compare[period_compare]", "time_window[time_window]"] }],
        ["several calculation items without the group-by column", { measures: ["Sales Value"], filters: [{ column: "period_compare[period_compare]", operator: "in", values: ["Current Period", "Prior Period"] }] }],
        ["a calculation group with not_in", { measures: ["Sales Value"], filters: [{ column: "period_compare[period_compare]", operator: "not_in", values: ["Prior Period"] }] }],
        ["an unknown calculation item", { measures: ["Sales Value"], filters: [{ column: "period_compare[period_compare]", operator: "equals", values: ["Last Period"] }] }],
        ["two filters on a calculation group", { measures: ["Sales Value"], groupBy: ["time_window[time_window]"], filters: [{ column: "time_window[time_window]", operator: "equals", values: ["Prior Year"] }, { column: "time_window[time_window]", operator: "equals", values: ["Actual Year"] }] }],
    ])("refuses %s", (_name, spec) => {
        expect(() => buildQuery(chatCatalogue, spec)).toThrow(QueryError);
    });
});

/**
 * Business rule: a chat query takes one calculation group, as a group-by column or as a filter on one
 * item, and writes each value with the format of the item (docs/model.md, Calculation groups).
 */
describe("calculation groups", () => {
    it("offers the items of time_window and period_compare with their descriptions", () => {
        expect([...chatCatalogue.groups.keys()].sort()).toEqual(["period_compare[period_compare]", "time_window[time_window]"]);
        expect(chatCatalogue.groups.get("period_compare[period_compare]")?.items.map((item) => item.name)).toEqual([
            "Current Period", "Prior Period", "Index Current/Prior", "Variance Current/Prior",
        ]);
        for (const group of chatCatalogue.groups.values()) {
            expect(group.items.filter((item) => !item.description).map((item) => item.name)).toEqual([]);
        }
    });

    it("groups by the column of the group", () => {
        const { dax, plan } = buildQuery(chatCatalogue, { measures: ["Sales Value"], groupBy: ["period_compare[period_compare]"] });
        expect(dax).toContain("'period_compare'[period_compare],");
        expect(plan.item).toEqual({ column: "period_compare[period_compare]", fixed: null });
    });

    it("filters on one item", () => {
        const { dax, plan } = buildQuery(chatCatalogue, {
            measures: ["Sales Value"],
            filters: [{ column: "period_compare[period_compare]", operator: "equals", values: ["Prior Period"] }],
        });
        expect(dax).toContain("TREATAS ( { \"Prior Period\" }, 'period_compare'[period_compare] )");
        expect(plan.item).toEqual({ column: "period_compare[period_compare]", fixed: "Prior Period" });
    });

    it("keeps the plan of a query without a group as before", () => {
        expect(buildQuery(chatCatalogue, { measures: ["Sales Value"] }).plan.item).toBeUndefined();
    });

    it("gives each value the format of the item of the row", () => {
        const { plan } = buildQuery(chatCatalogue, { measures: ["Sales Value"], groupBy: ["period_compare[period_compare]"] });
        const format = (item: string, measureFormat: string) => valueFormat(chatCatalogue, plan, { "period_compare[period_compare]": item }, measureFormat);
        expect(format("Current Period", "#,0")).toBe("#,0");
        expect(format("Prior Period", "0.0%")).toBe("0.0%");
        expect(format("Index Current/Prior", "#,0")).toBe("+0.0%;-0.0%;0.0%");
        expect(format("Variance Current/Prior", "#,0")).toBe("+#,0;-#,0;#,0");
        expect(format("Variance Current/Prior", "0.0%")).toBe("+0.00%;-0.00%;0.00%");
    });

    it("writes the values of a grouped query with the format of each item", async () => {
        const result = await runChatTool("query", { measures: ["Sales Value"], group_by: ["period_compare[period_compare]"] }, async () => [
            { "period_compare[period_compare]": "Current Period", "[__m1]": 1200 },
            { "period_compare[period_compare]": "Index Current/Prior", "[__m1]": -0.25 },
            { "period_compare[period_compare]": "Variance Current/Prior", "[__m1]": -400 },
        ], "en-US");
        expect(result.rows).toEqual([
            { "period_compare[period_compare]": "Current Period", "Sales Value": "1,200" },
            { "period_compare[period_compare]": "Index Current/Prior", "Sales Value": "-25.0%" },
            { "period_compare[period_compare]": "Variance Current/Prior", "Sales Value": "-400" },
        ]);
    });
});

describe("buildValuesQuery", () => {
    it("lists the values of a column with a search", () => {
        const { dax } = buildValuesQuery(chatCatalogue, "customer[city]", "Nor");
        expect(dax).toBe(
            "DEFINE\n" +
            "    VAR __values = FILTER ( VALUES ( 'customer'[city] ), CONTAINSSTRING ( 'customer'[city], \"Nor\" ) )\n" +
            "EVALUATE\n" +
            "    TOPN ( 101, __values, 'customer'[city], ASC )",
        );
    });

    it("refuses a search on a column that holds no text", () => {
        expect(() => buildValuesQuery(chatCatalogue, "date[year]", "20")).toThrow(QueryError);
    });
});

describe("shapeRows", () => {
    it("renames, sorts and cuts the rows", () => {
        const { rows, more } = shapeRows(
            [{ "customer[name]": "A", "[__m1]": 1 }, { "customer[name]": "B", "[__m1]": 3 }, { "customer[name]": "C", "[__m1]": null }],
            { rename: { "[__m1]": "Sales Value" }, sortKey: "[__m1]", descending: true, limit: 2 },
        );
        expect(rows).toEqual([{ "customer[name]": "B", "Sales Value": 3 }, { "customer[name]": "A", "Sales Value": 1 }]);
        expect(more).toBe(true);
    });
});

describe("the test questions", () => {
    it.each(chatQuestions)("builds the query of question $id and returns the DAX that ran", async ({ input }) => {
        const ran: string[] = [];
        const result = await runChatTool("query", input, async (dax) => {
            ran.push(dax);
            return [];
        }, "en-US");
        expect(ran).toHaveLength(1);
        expect(result.dax).toBe(ran[0]);
        expect(result.rows).toEqual([]);
        expect(banned(ran[0])).toBeNull();
    });
});

describe("the banned DAX", () => {
    it("catches every banned word", () => {
        for (const dax of ["DEFINE MEASURE 'x'[y] = 1", "CALCULATE ( [a] )", "DIVIDE ( 1, 2 )", "FORMAT ( 1, \"0\" )", "SUM ( t[c] )", "SUMX ( t, 1 )", "COUNTROWS ( t )", "AVERAGE ( t[c] )", "MIN ( t[c] )", "MAX ( t[c] )"]) {
            expect(banned(dax)).not.toBeNull();
        }
    });

    it("is in no query that the builder writes, for every operator and for list_values", async () => {
        const ran: string[] = [];
        const run = async (dax: string) => {
            ran.push(dax);
            return [];
        };
        await runChatTool("query", {
            measures: ["Sales Value", "Balance"],
            group_by: ["date[year]", "customer[name]"],
            filters: [
                { column: "customer[name]", operator: "in", values: ["SUM(", "MAX("] },
                { column: "item[cluster]", operator: "not_in", values: ["COUNT("] },
                { column: "date[date]", operator: "between", values: ["2025-01-01", "2026-12-31"] },
                { column: "date[year]", operator: "at_least", values: [2025] },
                { column: "date[month]", operator: "at_most", values: [12] },
            ],
            sort_by: "customer[name]",
            sort_direction: "ascending",
            top_n: 5,
        }, run, "en-US");
        await runChatTool("list_values", { column: "customer[name]", search: "CALCULATE(" }, run, "en-US");
        expect(ran).toHaveLength(2);
        for (const dax of ran) {
            expect(banned(dax)).toBeNull();
        }
    });
});
