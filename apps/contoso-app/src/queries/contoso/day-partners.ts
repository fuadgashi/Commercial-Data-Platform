import { daxFilters, type Filters } from "./filters";
import { daxDays } from "./period";

/**
 * The partners that bought on one day, or in one month of the period, of Contoso → Sales, the
 * largest first: the sales, the same days last year, the plan to date, the change against each,
 * the gross margin, the products, the invoices and the returns of each. A partner without sales in the period is left
 * out. A partner that is a distributor has the plan of its distributor; any other partner stands
 * its own sales in for a plan, as `Sales Plan` does. Runs only when a day or a month of the list is open. The data set is fixed to
 * Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function query(from: Date, to: Date, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxDays(from, to)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        customer[name],
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters, undefined, "        ")},
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "plan", [Sales Plan YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "margin", [Gross Margin Actual Year],
        "products", [Products Count Actual Year],
        "invoices", [Invoices Count Actual Year],
        "returns", [Returns Value Actual Year]
    ),
    NOT ISBLANK([sales])
)
ORDER BY [sales] DESC`;
}

export interface DayPartner {
    name: string | null;
    sales: number | null;
    prior: number | null;
    plan: number | null;
    prior_index: number | null;
    plan_index: number | null;
    margin: number | null;
    products: number | null;
    invoices: number | null;
    /** Returns are booked negative in the model. */
    returns: number | null;
}
