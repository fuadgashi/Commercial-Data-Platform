import { daxFilters, daxText, FILTER_COLUMNS, type Filters } from "./filters";
import type { Selection } from "./item-partners";
import { daxPeriod, type Period } from "./period";

/**
 * The retailers of Contoso → Items → Retailers: the distributors' sales to the retailers
 * (the sell-out, `data_set_order` 2) of the chosen family or item, or of every item when none
 * is chosen. The filters of the page apply (`filters.ts`); the partner filter there reads the
 * distributor, as Contoso's customer. A sell-out row without a tax number (Proseware, and Tailspin
 * where `TailspinTaxNo.xlsx` holds none) has no retailer, and the model counts no retailer for it.
 */

/** The choice of the page as a filter argument, led by a comma and a new line; none for every item. */
function chosen(selection: Selection, indent: string): string {
    return selection ? `,\n${indent}TREATAS({ ${daxText(selection.name)} }, ${FILTER_COLUMNS[selection.kind]})` : "";
}

/**
 * The four tiles: the sell-out against the same days last year, the retailers that bought, the
 * new ones (a sale in the period and none in the same days last year) and the ones that stopped
 * (a sale in the same days last year and none in the period), as the model counts them.
 */
export function kpisQuery(period: Period, selection: Selection, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "retailers", [Numeric Distribution Actual Year],
        "retailers_prior", [Numeric Distribution Prior Year YTD],
        "retailers_index", [Index Numeric Distribution Actual/Prior YTD],
        "new", [Numeric Distribution New Actual Year],
        "lost", [Numeric Distribution Lost Actual Year],
        "same_days_label", [Last Year Same Days | MeasureLabel]
    ),
    _period,
    TREATAS({ 2 }, data_set[data_set_order])${chosen(selection, "    ")}${daxFilters(filters)}
)`;
}

export interface RetailerKpis {
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    new: number | null;
    lost: number | null;
    same_days_label: string | null;
}

/**
 * One row per retailer that bought in the period or in the same days last year, or that the model
 * counts as new or as stopped (a sell-out that nets to nothing still counts a retailer): the sell-out and
 * the same days last year, the difference and the change, the retailer's share of the sell-out of
 * the choice, the packs, the place where it bought most and its cluster. The months with a sale
 * read this year from 1 January to today, and the last sale and the days since it every date, so
 * a retailer that stopped shows when it bought last. `new` and `lost` are 1 for a new retailer and
 * for one that stopped. The sell-out without a retailer in the list of retailers, a row without a
 * tax number or with one that the list lacks, comes as one row with no `tax_no`; there `new`, `lost`
 * and `retailers` count the tax numbers that the list lacks, so the rows add up to the tiles.
 */
export function tableQuery(period: Period, selection: Selection, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), TODAY())
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        retailer[tax_no],
        retailer[name],
        retailer[cluster],
        _period,
        TREATAS({ 2 }, data_set[data_set_order])${chosen(selection, "        ")}${daxFilters(filters, undefined, "        ")},
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "difference", [Variance Sales Value Actual/Prior YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "share", [Sales Value Actual Year Customer Share],
        "packs", [Sales Quantity Actual Year],
        "place", [Customer Main Place],
        "retailers", [Numeric Distribution Actual Year],
        "new", [Numeric Distribution New Actual Year],
        "lost", [Numeric Distribution Lost Actual Year],
        "months", CALCULATE([Months with Sales Actual Year], _this_year),
        "last_sale", CALCULATE([Last Sale Date], REMOVEFILTERS('date')),
        "days_since", CALCULATE([Days Since Last Sale], REMOVEFILTERS('date'))
    ),
    NOT ISBLANK([sales]) || NOT ISBLANK([prior]) || [new] > 0 || [lost] > 0
)
ORDER BY [sales] DESC, [prior] DESC`;
}

export interface RetailerRow {
    /** The tax number: the key of the row, never shown. Blank on the row without a retailer. */
    tax_no: number | null;
    name: string | null;
    cluster: string | null;
    /** Blank for a retailer that bought in the same days last year only. */
    sales: number | null;
    prior: number | null;
    difference: number | null;
    prior_index: number | null;
    share: number | null;
    packs: number | null;
    place: string | null;
    /** 1 for a retailer that bought in the period; on the row without a retailer, the tax numbers the list lacks. */
    retailers: number | null;
    new: number | null;
    lost: number | null;
    months: number | null;
    /** The date of the last sale, as the model gives a date. */
    last_sale: string | null;
    days_since: number | null;
}

/**
 * The packs of each retailer by month, from 1 January last year to today, whatever the period:
 * the months of this year make the columns of the view by month, and last year's the same month
 * on hover. `month` is the year and the month as one number, such as 202612.
 */
export function monthsQuery(selection: Selection, filters: Filters): string {
    return `DEFINE
    VAR _two_years = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()) - 1, 1, 1), TODAY())
EVALUATE
SUMMARIZECOLUMNS(
    retailer[tax_no],
    'date'[year_month_key],
    _two_years,
    TREATAS({ 2 }, data_set[data_set_order])${chosen(selection, "    ")}${daxFilters(filters)},
    "packs", [Sales Quantity]
)`;
}

export interface RetailerMonth {
    tax_no: number | null;
    year_month_key: number;
    packs: number | null;
}

/**
 * The last sale in the file of each distributor, every item and every date: how fresh the sell-out
 * of each is. Proseware reports by month, on the 1st of the month.
 */
export const freshnessQuery = `EVALUATE
SUMMARIZECOLUMNS(
    distributor[distributor],
    TREATAS({ 2 }, data_set[data_set_order]),
    "last_sale", [Last Sale Date]
)
ORDER BY distributor[distributor]`;

export interface DistributorFreshness {
    distributor: string | null;
    last_sale: string | null;
}
