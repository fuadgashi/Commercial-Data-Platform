import { daxFilters, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * The day-by-day list of Contoso → Sales: for each day of the period, or for each month of a
 * period longer than a month, Contoso's own sales, the same days last year, the gross margin, the
 * partners that bought, the products, the invoices and the returns, and the change against the
 * same days last year, and the plan to date and the change against it (gold spreads the plan over
 * the working days, so a day has its own). Every day of
 * the period comes back, with blanks on a day without sales, so the list shows a working day
 * without sales.
 * The data set is fixed to Contoso (`data_set_order` 1), and the filters of the page apply
 * (`filters.ts`).
 */
export function query(period: Period, grain: "day" | "month", filters: Filters): string {
    const columns = grain === "day" ? "'date'[date], 'date'[working_day]" : "'date'[month], 'date'[month_name]";
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE('date', ${columns}),
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "plan", [Sales Plan YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "margin", [Gross Margin Actual Year],
        "partners", [Numeric Distribution Actual Year],
        "products", [Products Count Actual Year],
        "invoices", [Invoices Count Actual Year],
        "returns", [Returns Value Actual Year]
    ),
    _period,
    _contoso${daxFilters(filters)}
)
ORDER BY ${grain === "day" ? "'date'[date]" : "'date'[month]"}`;
}

export interface SalesDay {
    /** The day, for the grain `day`. */
    date?: string | Date | null;
    /** 1 on a working day, for the grain `day`. */
    working_day?: number | null;
    /** The month number, for the grain `month`. */
    month?: number | null;
    month_name?: string | null;
    sales: number | null;
    /** The same days last year: the same date, or the same days of the month. */
    prior: number | null;
    /** The change against the same days last year. */
    prior_index: number | null;
    /** The plan to date. */
    plan: number | null;
    /** The change against the plan to date. */
    plan_index: number | null;
    margin: number | null;
    partners: number | null;
    products: number | null;
    invoices: number | null;
    /** Returns are booked negative in the model. */
    returns: number | null;
}
