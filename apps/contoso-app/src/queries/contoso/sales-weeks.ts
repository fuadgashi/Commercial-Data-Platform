import { daxFilters, daxText, FILTER_COLUMNS, type Filters } from "./filters";
import type { Selection } from "./item-partners";

/**
 * The weeks of this year for the chart of the card Sales of Contoso → Items: each week of
 * each month, as the date table splits a month into weeks from Monday (`week_month`), so a week
 * that runs over the end of a month stands in both months. For each week: its first and last
 * date, Contoso's own sales up to today, the whole same days last year and the same days up to
 * today with the change against them, and the plan of the week and the plan up to today with
 * the change against it, in value and in quantity, for the chosen family or item of the list
 * when one is chosen. The quantity of last year is the model's `PrevYear` over `Sales Quantity`
 * and the plan in quantity `Sales Plan Quantity`, and to date `Sales Quantity Prior Year YTD` and
 * `Sales Plan Quantity YTD`, as in `items-table.ts`. The query reads the whole of this year
 * as the date filter, whatever the period; the chart marks the months of the period. The data set
 * is fixed to Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function query(filters: Filters, selection: Selection = null): string {
    const chosen = selection ? `,\n    TREATAS({ ${daxText(selection.name)} }, ${FILTER_COLUMNS[selection.kind]})` : "";
    return `DEFINE
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE('date', 'date'[month], 'date'[month_name], 'date'[week_month]),
        "from", CALCULATE(MIN('date'[date])),
        "to", CALCULATE(MAX('date'[date])),
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year],
        "prior_days", [Sales Value Prior Year YTD],
        "sales_index", [Index Sales Value Actual/Prior YTD],
        "plan", [Sales Plan],
        "plan_days", [Sales Plan YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "packs", [Sales Quantity Actual Year],
        "packs_prior", PrevYear([Sales Quantity]),
        "packs_prior_days", [Sales Quantity Prior Year YTD],
        "packs_index", [Index Sales Quantity Actual/Prior YTD],
        "packs_plan", [Sales Plan Quantity],
        "packs_plan_days", [Sales Plan Quantity YTD],
        "packs_plan_index", IndexDif([Sales Quantity Actual Year], [Sales Plan Quantity YTD])
    ),
    _this_year,
    _contoso${chosen}${daxFilters(filters)}
)
ORDER BY 'date'[month], 'date'[week_month]`;
}

/** A week with its figures in value. */
export interface ValueWeek {
    month: number;
    month_name: string | null;
    /** The week of the month, from 1, Monday start. */
    week_month: number;
    /** The first and the last date of the week within the month. */
    from: unknown;
    to: unknown;
    /** This year up to today: the week in progress holds its first days only. */
    sales: number | null;
    /** The whole same days last year. */
    prior: number | null;
    /** The same days last year up to today's date. */
    prior_days: number | null;
    /** The change against the same days last year up to today. */
    sales_index: number | null;
    plan: number | null;
    /** The plan up to today. */
    plan_days: number | null;
    /** The change against the plan up to today. */
    plan_index: number | null;
}

/** A week with its figures in value and in quantity. */
export interface SalesWeek extends ValueWeek {
    /** The same figures in quantity. */
    packs: number | null;
    packs_prior: number | null;
    packs_prior_days: number | null;
    packs_index: number | null;
    packs_plan: number | null;
    packs_plan_days: number | null;
    packs_plan_index: number | null;
}
