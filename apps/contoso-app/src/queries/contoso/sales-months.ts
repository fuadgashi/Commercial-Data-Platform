import { daxFilters, type Filters } from "./filters";

/**
 * The months of this year for Contoso → Sales: the line of the card Sales, the figures of a
 * month the card shows while the pointer is on the line, and the small bars of the other five
 * figures. For each month: Contoso's own sales up to today, the whole same month last year, the
 * same days last year and the change against them, the plan of the month, the plan to date and the
 * change against it; then gross profit, the products, the payments, the invoices and the returns, each with
 * the whole same month last year. The query reads the whole of this year as the date
 * filter, whatever the period, so the line always shows the year; the page marks the months of the
 * period. The data set is fixed to Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function query(filters: Filters): string {
    return `DEFINE
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE('date', 'date'[month], 'date'[month_name]),
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year],
        "prior_days", [Sales Value Prior Year YTD],
        "sales_index", [Index Sales Value Actual/Prior YTD],
        "plan", [Sales Plan],
        "plan_days", [Sales Plan YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "gross_profit", [Gross Profit Actual Year],
        "gross_profit_prior", [Gross Profit Prior Year],
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year],
        "payments", [Received Payments Actual Year],
        "payments_prior", [Received Payments Prior Year],
        "invoices", [Invoices Count Actual Year],
        "invoices_prior", [Invoices Count Prior Year],
        "returns", [Returns Value Actual Year],
        "returns_prior", [Returns Value Prior Year]
    ),
    _this_year,
    _contoso${daxFilters(filters)}
)
ORDER BY 'date'[month]`;
}

export interface SalesMonth {
    month: number;
    month_name: string | null;
    /** This year up to today: the month in progress holds its first days only. */
    sales: number | null;
    /** The whole same month last year. */
    prior: number | null;
    /** The same days last year: the whole month for a month past, the days up to today for this month. */
    prior_days: number | null;
    /** The change against the same days last year. */
    sales_index: number | null;
    plan: number | null;
    /** The plan to date: the plan of the month for a month past. */
    plan_days: number | null;
    /** The change against the plan to date. */
    plan_index: number | null;
    gross_profit: number | null;
    gross_profit_prior: number | null;
    products: number | null;
    products_prior: number | null;
    payments: number | null;
    payments_prior: number | null;
    invoices: number | null;
    invoices_prior: number | null;
    /** Returns are booked negative in the model. */
    returns: number | null;
    returns_prior: number | null;
}
