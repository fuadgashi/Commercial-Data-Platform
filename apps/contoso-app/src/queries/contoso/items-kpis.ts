import { daxFilters, daxText, FILTER_COLUMNS, type Filters } from "./filters";
import type { Selection } from "./item-partners";
import { daxPeriod, type Period } from "./period";

/**
 * The figures of Contoso → Items for the period: sales against the plan, the presence of the
 * products, the invoices issued and the products per invoice, each with the same days last year.
 * The presence and the invoices add the best month of the last 12 complete months, and the
 * products per invoice the best month of this year, as the model keeps it.
 *
 * As in `sales-kpis.ts`: the best month reads without the date filter, the plan of the whole month
 * with this month as the date filter, and the whole of last year with this year as the date filter,
 * which the `… Prior Year` measures shift a year back. The window of the
 * period ends today at the latest, so `Products per Invoice Prior Year` is the same days last year.
 * The sales, the plan and the same days last year, in value and in quantity, read for the chosen
 * family or item when one is chosen, as the list and Partners do; the other figures read every
 * item. The quantity of the same days last year is `Sales Quantity Prior Year YTD` with its change
 * `Index Sales Quantity Actual/Prior YTD`, and the plan in quantity to date `Sales Plan Quantity YTD`
 * with its change by the model's `IndexDif`, as in `items-table.ts`.
 * The data set is fixed to Contoso (`data_set_order` 1), and the filters of the page apply
 * (`filters.ts`).
 */
export function query(period: Period, filters: Filters, selection: Selection = null): string {
    // The sales part follows the choice of the list
    const chosen = (measure: string) => (selection ? `CALCULATE(${measure}, TREATAS({ ${daxText(selection.name)} }, ${FILTER_COLUMNS[selection.kind]}))` : measure);
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
    VAR _this_month = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), MONTH(TODAY()), 1), EOMONTH(TODAY(), 0))
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
EVALUATE
CALCULATETABLE(
    ROW(
        "sales", ${chosen("[Sales Value Actual Year]")},
        "sales_prior", ${chosen("[Sales Value Prior Year YTD]")},
        "sales_index", ${chosen("[Index Sales Value Actual/Prior YTD]")},
        "plan", ${chosen("[Sales Plan YTD]")},
        "plan_index", ${chosen("[Index Sales Value Actual/Plan YTD]")},
        "plan_month", ${chosen("CALCULATE([Sales Plan], _this_month)")},
        "packs", ${chosen("[Sales Quantity Actual Year]")},
        "packs_prior", ${chosen("[Sales Quantity Prior Year YTD]")},
        "packs_index", ${chosen("[Index Sales Quantity Actual/Prior YTD]")},
        "packs_plan", ${chosen("[Sales Plan Quantity YTD]")},
        "packs_plan_index", ${chosen("IndexDif([Sales Quantity Actual Year], [Sales Plan Quantity YTD])")},
        "packs_plan_month", ${chosen("CALCULATE([Sales Plan Quantity], _this_month)")},
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year YTD],
        "products_index", [Index Products Count Actual/Prior YTD],
        "products_best", CALCULATE([Products Count Monthly Max], REMOVEFILTERS('date')),
        "products_last_year", CALCULATE([Products Count Prior Year], _this_year),
        "invoices", [Invoices Count Actual Year],
        "invoices_prior", [Invoices Count Prior Year YTD],
        "invoices_index", [Index Invoices Count Actual/Prior YTD],
        "invoices_best", CALCULATE([Invoices Count Monthly Max], REMOVEFILTERS('date')),
        "invoices_last_year", CALCULATE([Invoices Count Prior Year], _this_year),
        "per_invoice", [Products per Invoice Actual Year],
        "per_invoice_prior", [Products per Invoice Prior Year],
        "per_invoice_index", [Index Products per Invoice Actual/Prior],
        "per_invoice_best", CALCULATE([Products per Invoice Actual Year Monthly Max], REMOVEFILTERS('date')),
        "per_invoice_last_year", CALCULATE([Products per Invoice Prior Year], _this_year),
        "same_days_label", [Last Year Same Days | MeasureLabel],
        "prior_label", [Prior Year | MeasureLabel],
        "plan_label", [Sales Plan | MeasureLabel],
        "best_label", [Monthly Max | MeasureLabel],
        "products_label", [Products Count | MeasureLabel]
    ),
    _period,
    _contoso${daxFilters(filters)}
)`;
}

export interface ItemsKpis {
    sales: number | null;
    sales_prior: number | null;
    sales_index: number | null;
    plan: number | null;
    plan_index: number | null;
    /** The plan of the whole of this month. */
    plan_month: number | null;
    /** The same figures in quantity. */
    packs: number | null;
    packs_prior: number | null;
    packs_index: number | null;
    packs_plan: number | null;
    packs_plan_index: number | null;
    packs_plan_month: number | null;
    products: number | null;
    products_prior: number | null;
    products_index: number | null;
    products_best: number | null;
    products_last_year: number | null;
    invoices: number | null;
    invoices_prior: number | null;
    invoices_index: number | null;
    invoices_best: number | null;
    invoices_last_year: number | null;
    /** Product lines per invoice. */
    per_invoice: number | null;
    per_invoice_prior: number | null;
    per_invoice_index: number | null;
    /** The best month of this year to date. */
    per_invoice_best: number | null;
    per_invoice_last_year: number | null;
    same_days_label: string | null;
    prior_label: string | null;
    plan_label: string | null;
    best_label: string | null;
    products_label: string | null;
}
