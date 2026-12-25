import { daxFilters, daxText, FILTER_COLUMNS, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * The side panel of an item of Contoso → Items: the price of the item in the period, and its
 * stock today. Every value is a measure of the model.
 */

/**
 * The net price of the item with the same days last year and the change, and the list price, in
 * the period: each the amount over the quantity sold, without VAT. Contoso's own sales
 * (`data_set_order` 1), as Partners reads them, and the filters of the page apply (`filters.ts`).
 */
export function priceQuery(period: Period, item: string, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "net_price", [Net Price ex VAT Actual Year],
        "net_price_prior", [Net Price ex VAT Prior Year],
        "net_price_index", [Index Net Price ex VAT Actual/Prior],
        "list_price", [List Price ex VAT Actual Year]
    ),
    _period,
    TREATAS({ 1 }, data_set[data_set_order]),
    TREATAS({ ${daxText(item)} }, ${FILTER_COLUMNS.item})${daxFilters(filters)}
)`;
}

export interface ItemPrice {
    net_price: number | null;
    net_price_prior: number | null;
    net_price_index: number | null;
    list_price: number | null;
}

/**
 * The net price and the list price of the item in each month of the 12 months up to today, whatever
 * the period, for the chart under the net price: from the 1st of the month a year back to today. A month with
 * no sales has no row. Contoso's own sales and the filters of the page apply, as in `priceQuery`.
 * `year_month_key` is the year and the month as one number, such as 202612.
 */
export function priceMonthsQuery(item: string, filters: Filters): string {
    return `DEFINE
    VAR _year = DATESBETWEEN('date'[date], EOMONTH(TODAY(), -12) + 1, TODAY())
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _year,
    TREATAS({ 1 }, data_set[data_set_order]),
    TREATAS({ ${daxText(item)} }, ${FILTER_COLUMNS.item})${daxFilters(filters)},
    "net_price", [Net Price ex VAT],
    "list_price", [List Price ex VAT]
)
ORDER BY 'date'[year_month_key]`;
}

export interface ItemPriceMonth {
    year_month_key: number;
    net_price: number | null;
    list_price: number | null;
}

/**
 * The stock of the item today, whatever the period: the total of the central store and the
 * distributors with its days of cover, as the model counts it; the quantity in the central store, in the
 * production stores and at the distributors, with the days of cover of the central store and of the
 * distributors; and the balance of the central store at the end of the year, with its colour,
 * "bad" when the model counts the item short (`docs/business-rules.md, Stock`).
 */
export function stockQuery(item: string): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "total", [Stock Packs Total],
        "total_days", [Stock Cover Days Total],
        "central", [Stock Packs Central Store],
        "central_days", [Stock Cover Days Central Store],
        "production", [Stock Packs Production Store],
        "distributors", [Distributor Stock Packs],
        "distributor_days", [Distributor Stock Cover Days],
        "balance", [Central Store Balance Year-End],
        "balance_color", [Central Store Balance Year-End Color]
    ),
    TREATAS({ ${daxText(item)} }, ${FILTER_COLUMNS.item})
)`;
}

export interface ItemStock {
    /** The central store and the distributors; the production stores stay out, as in the model. */
    total: number | null;
    total_days: number | null;
    central: number | null;
    central_days: number | null;
    production: number | null;
    distributors: number | null;
    distributor_days: number | null;
    /** The packs left in the central store at the end of the year; below zero when the item runs short. */
    balance: number | null;
    /** "bad" when the model counts the item short, otherwise blank. */
    balance_color: string | null;
}
