import { daxFilters, daxText, ITEM_FILTERS, type Filters } from "../contoso/filters";

/**
 * Stock → Overview: the stock today, whatever the period, as the model counts it on the report's `Stock` page
 * (docs/business-rules.md, Stock): the central store and the production stores from Business Central, and each supply group of distributors
 * from its latest count brought to today. Every query reads the sell-out data set, as the stock of Distributors does, and
 * the filters on the items; the partner filter does not apply. Every figure and every status is a measure of the model.
 */
const SELL_OUT = "TREATAS({ 2 }, data_set[data_set_order])";

const itemFilters = (filters: Filters, indent = "    ") => daxFilters(filters, ITEM_FILTERS, indent);
/** One product by its item number, as the model counts the products, since two can share a name. */
const ofItem = (itemNo: string | null, indent = "    ") => (itemNo === null ? "" : `,\n${indent}TREATAS({ ${daxText(itemNo)} }, 'item'[item_no])`);

/**
 * The four figures at the top: the total, the central store, the distributors and the production stores, with the pace of the
 * sales; of all products or of one (`itemNo`), for the row of the distributors in Where the stock is and in the panel of a product.
 */
export function totalsQuery(filters: Filters, itemNo: string | null = null): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    ${SELL_OUT}${itemFilters(filters)}${ofItem(itemNo)},
    "total_packs", [Stock Packs Total],
    "total_cover", [Stock Cover Days Total],
    "central_packs", [Stock Packs Central Store],
    "central_value", [Stock Value Central Store],
    "central_cover", [Stock Cover Days Central Store],
    "distributor_packs", [Distributor Stock Packs],
    "distributor_cover", [Distributor Stock Cover Days],
    "count_date", CALCULATE(MAX(stock[count_date]), REMOVEFILTERS('item')),
    "production_packs", [Stock Packs Production Store],
    "production_value", [Stock Value Production Store],
    "pace", [Sell-out Packs per Day]
)`;
}

export interface Totals {
    total_packs: number | null;
    total_cover: number | null;
    central_packs: number | null;
    central_value: number | null;
    central_cover: number | null;
    distributor_packs: number | null;
    distributor_cover: number | null;
    count_date: string | null;
    production_packs: number | null;
    production_value: number | null;
    pace: number | null;
}

/**
 * Where the stock is: one row per place of `stock_place`, the central store first, then each supply group, also a group that
 * sends no count (no packs); of all products or of one (`itemNo`). The pace is the sales per day that the cover of the
 * row reads: of all distributors for the central store, of the group for a group.
 */
export function placesQuery(filters: Filters, itemNo: string | null = null): string {
    return `EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE(stock_place, stock_place[sort], stock_place[place], stock_place[supply_group]),
        "packs", [Stock Place Packs],
        "cover", [Stock Place Cover Days],
        "count_date", VAR _group = stock_place[supply_group] RETURN IF(NOT ISBLANK(_group), CALCULATE(MAX(stock[count_date]), REMOVEFILTERS('item'), REMOVEFILTERS(distributor), distributor[supply_group] = _group)),
        "pace", VAR _group = stock_place[supply_group] RETURN IF(ISBLANK(_group), [Sell-out Packs per Day], CALCULATE([Sell-out Packs per Day], distributor[supply_group] = _group))
    ),
    ${SELL_OUT}${itemFilters(filters)}${ofItem(itemNo)}
)
ORDER BY stock_place[sort]`;
}

export interface Place {
    sort: number;
    place: string | null;
    supply_group: string | null;
    packs: number | null;
    cover: number | null;
    count_date: string | null;
    pace: number | null;
}

/**
 * The side panel of a place: one row per product with stock in the place of `stock_place` whose `sort` is `place`, the
 * largest quantity first, with the days it lasts there, as the row of the place counts them.
 */
export function placeItemsQuery(filters: Filters, place: number): string {
    if (!Number.isInteger(place)) throw new Error(`The place must be a whole number: ${place}`);
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        ${SELL_OUT}${itemFilters(filters, "        ")},
        TREATAS({ ${place} }, stock_place[sort]),
        "packs", [Stock Place Packs],
        "cover", [Stock Place Cover Days]
    ),
    [packs] <> 0
)
ORDER BY [packs] DESC, 'item'[description], 'item'[item_no]`;
}

export interface PlaceItem {
    item_no: string;
    description: string | null;
    packs: number | null;
    cover: number | null;
}

/**
 * Stock by product and Watch: one row per product with stock anywhere or sales in the last 90 days, the largest
 * total first. `status` is the model's `Stock Status`: "low", "over" or blank.
 */
export function itemsQuery(filters: Filters): string {
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        ${SELL_OUT}${itemFilters(filters, "        ")},
        "central", [Stock Packs Central Store],
        "distributors", [Distributor Stock Packs],
        "total", [Stock Packs Total],
        "pace", [Sell-out Packs per Day],
        "cover", [Stock Cover Days Total],
        "production", [Stock Packs Production Store],
        "central_value", [Stock Value Central Store],
        "status", [Stock Status]
    ),
    [total] <> 0 || [pace] > 0 || [production] > 0
)
ORDER BY [total] DESC, 'item'[description], 'item'[item_no]`;
}

export type Status = "low" | "over";

export interface StockRow {
    item_no: string;
    description: string | null;
    central: number | null;
    distributors: number | null;
    total: number | null;
    pace: number | null;
    cover: number | null;
    production: number | null;
    central_value: number | null;
    status: Status | null;
}
