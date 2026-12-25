import { daxFilters, daxText, ITEM_FILTERS, type Filters } from "../contoso/filters";

/**
 * Stock → Orders: what the distributors sold this year, what they will still sell to 31 December and whether the stock
 * covers it, as the report's `Orders` page counts it (docs/business-rules.md, Stock). The distributors keep their stock, so what they will
 * sell is what they will order. Every query reads the sell-out data set and the filters on the items; the partner filter
 * does not apply. Every figure, every change and every shortage is a measure or a function of the model.
 */
const SELL_OUT = "TREATAS({ 2 }, data_set[data_set_order])";

const itemFilters = (filters: Filters, indent = "    ") => daxFilters(filters, ITEM_FILTERS, indent);
/** One product by its item number, as the model counts the products, since two can share a name. */
const ofItem = (itemNo: string | null, indent = "    ") => (itemNo === null ? "" : `,\n${indent}TREATAS({ ${daxText(itemNo)} }, 'item'[item_no])`);

/**
 * The four figures at the top: sold so far, the orders to come, the expected year against the plan, and the products short;
 * of all products or of the chosen one (`itemNo`).
 */
export function figuresQuery(filters: Filters, itemNo: string | null = null): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    ${SELL_OUT}${itemFilters(filters)}${ofItem(itemNo)},
    "actual", [Sell-out Packs Actual Year],
    "prior_ytd", [Sell-out Packs Prior Year YTD],
    "actual_change", [Index Sell-out Packs Actual/Prior YTD],
    "ytg", [Sell-out Packs YTG],
    "prior_ytg", [Sell-out Packs Prior Year YTG],
    "ytg_change", IndexDif([Sell-out Packs YTG], [Sell-out Packs Prior Year YTG]),
    "projected", [Sell-out Packs Projected Year-End],
    "plan", [Sell-out Plan Packs],
    "plan_change", [Index Sell-out Packs Projected/Plan],
    "short_central", [Products Short Central Store Count],
    "short_production", [Products Short With Production Count]
)`;
}

export interface Figures {
    actual: number | null;
    prior_ytd: number | null;
    actual_change: number | null;
    ytg: number | null;
    prior_ytg: number | null;
    ytg_change: number | null;
    projected: number | null;
    plan: number | null;
    plan_change: number | null;
    short_central: number | null;
    short_production: number | null;
}

/**
 * Sales and forecast by month: one row per month of this year, with the sell-out so far, the forecast still to come,
 * the same month last year and the plan; of all products or of one (`itemNo`).
 */
export function monthsQuery(filters: Filters, itemNo: string | null = null): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    'date'[month],
    ${SELL_OUT}${itemFilters(filters)}${ofItem(itemNo)},
    "actual", [Sell-out Packs Actual Year],
    "ytg", [Sell-out Packs YTG],
    "prior", [Sell-out Packs Prior Year],
    "plan", [Sell-out Plan Packs]
)
ORDER BY 'date'[month]`;
}

export interface Month {
    month: number;
    actual: number | null;
    ytg: number | null;
    prior: number | null;
    plan: number | null;
}

/** Orders to come by distributor: the forecast of each distributor against last year's same days, the largest first; of all products or of one. */
export function distributorsQuery(filters: Filters, itemNo: string | null = null): string {
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        distributor[distributor],
        ${SELL_OUT}${itemFilters(filters, "        ")}${ofItem(itemNo, "        ")},
        "ytg", [Sell-out Packs YTG],
        "prior_ytg", [Sell-out Packs Prior Year YTG],
        "change", IndexDif([Sell-out Packs YTG], [Sell-out Packs Prior Year YTG])
    ),
    [ytg] > 0 || [prior_ytg] > 0
)
ORDER BY [ytg] DESC, distributor[distributor]`;
}

export interface Distributor {
    distributor: string | null;
    ytg: number | null;
    prior_ytg: number | null;
    change: number | null;
}

/**
 * Orders by product and Products short: one row per product with a sale this year, a forecast or stock, the
 * largest forecast first. `central_short` and `production_short` are "bad" when the model counts the product short.
 */
export function itemsQuery(filters: Filters): string {
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        ${SELL_OUT}${itemFilters(filters, "        ")},
        "actual", [Sell-out Packs Actual Year],
        "ytg", [Sell-out Packs YTG],
        "distributors", [Distributor Stock Packs],
        "central", [Stock Packs Central Store],
        "central_balance", [Central Store Balance Year-End],
        "production", [Stock Packs Production Store],
        "production_balance", [Stock Balance Year-End With Production],
        "central_short", [Central Store Balance Year-End Color],
        "production_short", [Stock Balance Year-End With Production Color]
    ),
    [actual] <> 0 || [ytg] <> 0 || [central] <> 0 || [production] <> 0
)
ORDER BY [ytg] DESC, 'item'[description], 'item'[item_no]`;
}

export interface ItemRow {
    item_no: string;
    description: string | null;
    actual: number | null;
    ytg: number | null;
    distributors: number | null;
    central: number | null;
    central_balance: number | null;
    production: number | null;
    production_balance: number | null;
    central_short: string | null;
    production_short: string | null;
}
