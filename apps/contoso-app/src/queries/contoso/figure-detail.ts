import { daxFilters, daxText, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/** A figure of Other figures on Contoso → Sales, or of the table of the figures on Contoso → Items. */
export type Figure = "gross_profit" | "products" | "payments" | "invoices" | "returns" | "per_invoice";

/**
 * The measures of the side panel of each figure, each a value of the model. Gross profit reads net
 * sales after discount and the cost of the goods sold, and the margin against the same days last
 * year; the payments read the collection rate with its two parts, and the balance at the end of the
 * period in its four age bands; the products read their count, and `items` lists them; the invoices read
 * their count, split by `document_type` of `sell_in` into invoices and credit memos, and
 * `invoices` lists them; the returns read their value, and `returnedItems`
 * lists the products returned; the products per invoice read their value.
 */
const MEASURES: Record<Figure, string[]> = {
    gross_profit: [
        `"net_sales", [Sales Net Value Actual Year]`,
        `"cost", [Sales Cost Actual Year]`,
        `"gross_profit", [Gross Profit Actual Year]`,
        `"margin", [Gross Margin Actual Year]`,
        `"margin_prior", [Gross Margin Prior Year YTD]`,
    ],
    products: [
        `"products", [Products Count Actual Year]`,
    ],
    payments: [
        `"payments", [Received Payments Actual Year]`,
        `"balance_start", [Balance At Period Start]`,
        `"invoiced", [Invoiced]`,
        `"collection_rate", [Collection Rate]`,
        `"band_0_30", [Balance 0-30 Days]`,
        `"band_31_60", [Balance 31-60 Days]`,
        `"band_61_90", [Balance 61-90 Days]`,
        `"band_over_90", [Balance Over 90 Days]`,
    ],
    invoices: [
        `"invoices", [Invoices Count Actual Year]`,
        `"invoice_docs", CALCULATE([Invoices Count Actual Year], sell_in[document_type] = "Invoice")`,
        `"credit_memo_docs", CALCULATE([Invoices Count Actual Year], sell_in[document_type] = "Credit memo")`,
    ],
    returns: [
        `"returns", [Returns Value Actual Year]`,
    ],
    per_invoice: [
        `"per_invoice", [Products per Invoice Actual Year]`,
    ],
};

/**
 * The side panel of one figure of Other figures: the measures of `MEASURES` under the period,
 * and the last sale in the data over every date, so the panel says how far the data reach. Runs
 * only while the panel is open. The data set is fixed to Contoso (`data_set_order` 1), and the
 * filters of the page apply (`filters.ts`).
 */
export function query(figure: Figure, period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _contoso = TREATAS({ 1 }, data_set[data_set_order])
EVALUATE
CALCULATETABLE(
    ROW(
        ${[...MEASURES[figure], `"last_sale", CALCULATE([Last Sale Date], REMOVEFILTERS('date'))`].join(",\n        ")}
    ),
    _period,
    _contoso${daxFilters(filters)}
)`;
}

/** One row of `query`: the columns of the chosen figure are set, the others are absent. */
export interface FigureDetail {
    net_sales?: number | null;
    cost?: number | null;
    gross_profit?: number | null;
    margin?: number | null;
    margin_prior?: number | null;
    products?: number | null;
    invoices?: number | null;
    /** The invoices of the count, without the credit memos. */
    invoice_docs?: number | null;
    /** The credit memos of the count. */
    credit_memo_docs?: number | null;
    payments?: number | null;
    balance_start?: number | null;
    invoiced?: number | null;
    collection_rate?: number | null;
    band_0_30?: number | null;
    band_31_60?: number | null;
    band_61_90?: number | null;
    band_over_90?: number | null;
    returns?: number | null;
    per_invoice?: number | null;
    /** The last sale in the data, over every date. */
    last_sale: unknown;
}

/**
 * The products sold in the period for the side panel of Product presence: each product that
 * `Products Count Actual Year` counts, as it counts the distinct `item_no` of the sales, with its
 * sales and packs, the largest sales first. Runs only while that panel is open. The data set is
 * fixed to Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function items(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
        "products", [Products Count Actual Year],
        "sales", [Sales Value Actual Year],
        "packs", [Sales Quantity Actual Year]
    ),
    [products] > 0
)
ORDER BY [sales] DESC`;
}

/** One row of `items`: a product sold in the period. */
export interface ItemSold {
    item_no: string | null;
    description: string | null;
    sales: number | null;
    packs: number | null;
}

/**
 * The products returned in the period for the side panel of Returns value: each product with a
 * value in `Returns Value Actual Year`, the largest return first; returns are booked negative, so
 * the largest return is the lowest value. Runs only while that panel is open. The data set is fixed
 * to Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function returnedItems(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    'item'[item_no],
    'item'[description],
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
    "returns", [Returns Value Actual Year]
)
ORDER BY [returns] ASC`;
}

/** One row of `returnedItems`: a product returned in the period, its value booked negative. */
export interface ItemReturned {
    item_no: string | null;
    description: string | null;
    returns: number | null;
}

/**
 * The invoices and credit memos issued in the period for the side panels of Invoices issued
 * and of Items per invoice: each document that `Invoices Count Actual Year` counts, as it counts
 * the distinct `document_no` of the sales, with its date, its customer, its product lines, the rows of
 * `sell_in`, cut at today by `YearToDay` as the `… Actual Year` measures are, and its sales, the latest first. Runs
 * only while one of those panels is open. The data set is fixed to Contoso (`data_set_order` 1), and the filters of the
 * page apply (`filters.ts`).
 */
export function invoices(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        sell_in[document_no],
        'date'[date],
        customer[name],
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
        "invoices", [Invoices Count Actual Year],
        "lines", YearToDay(COUNTROWS(sell_in)),
        "sales", [Sales Value Actual Year]
    ),
    [invoices] > 0
)
ORDER BY 'date'[date] DESC, sell_in[document_no] DESC`;
}

/** One row of `invoices`: a document issued in the period. */
export interface InvoiceIssued {
    document_no: string | null;
    date: unknown;
    name: string | null;
    /** The product lines of the document. */
    lines: number | null;
    sales: number | null;
}

/**
 * The products of one document for the side panel of Items per invoice, read when the document is
 * opened: each product on it with its quantity and its sales, the largest sales first, under the
 * period and the filters of the page, as `invoices` reads the document. The lines are the rows of
 * `sell_in`, not `Invoice Lines`: that measure sets its own filter on `document_no` and so drops
 * the filter on the one document. The data set is fixed to
 * Contoso (`data_set_order` 1).
 */
export function invoiceItems(documentNo: string, period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        _period,
        TREATAS({ ${daxText(documentNo)} }, sell_in[document_no]),
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
        "lines", YearToDay(COUNTROWS(sell_in)),
        "packs", [Sales Quantity Actual Year],
        "sales", [Sales Value Actual Year]
    ),
    [lines] > 0
)
ORDER BY [sales] DESC`;
}

/** One row of `invoiceItems`: a product on the document. */
export interface InvoiceItem {
    item_no: string | null;
    description: string | null;
    packs: number | null;
    sales: number | null;
}

