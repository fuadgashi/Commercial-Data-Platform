import { daxFilters, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * The figures of Contoso → Sales for the period: sales, gross profit, the presence of the
 * products, the payments received, the invoices issued and the returns, each with the same days
 * last year; the plan to date for sales; the best month of the
 * last 12 complete months for the others, and the lowest month for the returns. The totals of the
 * day-by-day list come from here.
 *
 * The best month (`MaxMonth( TwelMonthFull( … ) )`) is blank inside a period of this month, as
 * the 12 complete months end before it: the query reads it without the date filter. For a period
 * of this month the card sets sales against the plan of the whole month, read with the whole
 * month as the date filter, and notes the share of it due by today. For the
 * year the other five cards set this year against the whole of last year: the `… Prior Year`
 * measures read with the whole of this year as the date filter, which they shift a year back. The
 * data set is fixed to Contoso (`data_set_order` 1), and the filters of the page apply to every
 * value (`filters.ts`).
 */
export function query(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
    VAR _this_month = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), MONTH(TODAY()), 1), EOMONTH(TODAY(), 0))
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
EVALUATE
CALCULATETABLE(
    ROW(
        "sales", [Sales Value Actual Year],
        "sales_prior", [Sales Value Prior Year YTD],
        "sales_index", [Index Sales Value Actual/Prior YTD],
        "plan", [Sales Plan YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "plan_month", CALCULATE([Sales Plan], _this_month),
        "days_passed", [Working Days Month To Date],
        "days_total", CALCULATE([Working Days Total], _this_month),
        "gross_profit", [Gross Profit Actual Year],
        "gross_profit_prior", [Gross Profit Prior Year],
        "gross_profit_index", [Index Gross Profit Actual/Prior],
        "margin", [Gross Margin Actual Year],
        "margin_best", CALCULATE([Gross Margin Monthly Max], REMOVEFILTERS('date')),
        "gross_profit_last_year", CALCULATE([Gross Profit Prior Year], _this_year),
        "margin_last_year", CALCULATE([Gross Margin Prior Year], _this_year),
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year YTD],
        "products_index", [Index Products Count Actual/Prior YTD],
        "products_best", CALCULATE([Products Count Monthly Max], REMOVEFILTERS('date')),
        "products_last_year", CALCULATE([Products Count Prior Year], _this_year),
        "payments", [Received Payments Actual Year],
        "payments_prior", [Received Payments Prior Year YTD],
        "payments_index", [Index Received Payments Actual/Prior YTD],
        "payments_best", CALCULATE([Received Payments Monthly Max], REMOVEFILTERS('date')),
        "payments_last_year", CALCULATE([Received Payments Prior Year], _this_year),
        "invoices", [Invoices Count Actual Year],
        "invoices_prior", [Invoices Count Prior Year YTD],
        "invoices_index", [Index Invoices Count Actual/Prior YTD],
        "invoices_best", CALCULATE([Invoices Count Monthly Max], REMOVEFILTERS('date')),
        "invoices_last_year", CALCULATE([Invoices Count Prior Year], _this_year),
        "returns", [Returns Value Actual Year],
        "returns_prior", [Returns Value Prior Year YTD],
        "returns_index", [Index Returns Value Actual/Prior YTD],
        "returns_lowest", CALCULATE([Returns Value Monthly Min], REMOVEFILTERS('date')),
        "returns_last_year", CALCULATE([Returns Value Prior Year], _this_year),
        "partners", [Numeric Distribution Actual Year],
        "same_days_label", [Last Year Same Days | MeasureLabel],
        "prior_label", [Prior Year | MeasureLabel],
        "plan_label", [Sales Plan | MeasureLabel],
        "best_label", [Monthly Max | MeasureLabel],
        "lowest_label", [Monthly Min | MeasureLabel],
        "days_label", [Working Days | MeasureLabel],
        "margin_label", [Gross Margin | MeasureLabel],
        "partners_label", [Points of Sale | MeasureLabel],
        "products_label", [Products Count | MeasureLabel],
        "invoices_label", [Invoices Count | MeasureLabel],
        "returns_label", [Returns Value | MeasureLabel]
    ),
    _period,
    _contoso${daxFilters(filters)}
)`;
}

export interface SalesKpis {
    sales: number | null;
    sales_prior: number | null;
    sales_index: number | null;
    plan: number | null;
    plan_index: number | null;
    /** The plan of the whole of this month. */
    plan_month: number | null;
    /** The working days of this month up to today, today included. */
    days_passed: number | null;
    /** The working days of the whole of this month. */
    days_total: number | null;
    gross_profit: number | null;
    gross_profit_prior: number | null;
    gross_profit_index: number | null;
    margin: number | null;
    /** The highest gross margin of a month of the last 12 complete months. */
    margin_best: number | null;
    /** The whole of last year, for the year. */
    gross_profit_last_year: number | null;
    margin_last_year: number | null;
    products: number | null;
    products_prior: number | null;
    products_index: number | null;
    products_best: number | null;
    products_last_year: number | null;
    payments: number | null;
    payments_prior: number | null;
    payments_index: number | null;
    payments_best: number | null;
    payments_last_year: number | null;
    /** Invoices and credit memos: the distinct document numbers of `sell_in`. */
    invoices: number | null;
    invoices_prior: number | null;
    invoices_index: number | null;
    invoices_best: number | null;
    invoices_last_year: number | null;
    /** Returns are booked negative in the model. */
    returns: number | null;
    returns_prior: number | null;
    /** Compared as amounts by the model: a rise means more returns. */
    returns_index: number | null;
    /** The month with the fewest returns of the last 12 complete months, booked negative. */
    returns_lowest: number | null;
    /** The returns of the whole of last year, booked negative. */
    returns_last_year: number | null;
    partners: number | null;
    same_days_label: string | null;
    prior_label: string | null;
    plan_label: string | null;
    best_label: string | null;
    lowest_label: string | null;
    days_label: string | null;
    margin_label: string | null;
    partners_label: string | null;
    products_label: string | null;
    invoices_label: string | null;
    returns_label: string | null;
}

/** Returns are booked negative in the model; the page shows the amount returned. */
export function returned(value: number | null): number | null {
    return value === null ? null : Math.abs(value);
}
