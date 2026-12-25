import { daxFilters, ITEM_FILTERS, type Filters } from "../contoso/filters";

/**
 * Stock → Expiry: the lots in the stores of Contoso today, whatever the period, as the report's page `Expiry` shows them
 * (docs/business-rules.md, Stock). The model gives each lot its expiry group and the status of its date; every figure is a measure of the
 * model. The filters on the items apply; the partner filter does not.
 */
const itemFilters = (filters: Filters) => daxFilters(filters, ITEM_FILTERS).replace(/^,\n {4}/, "");
/** The filters on the items as arguments between the columns and the figures, or nothing without a filter. */
const between = (filters: Filters) => {
    const chosen = itemFilters(filters);
    return chosen === "" ? "" : `\n    ${chosen},`;
};

/** The status of an expiry date: expired, or in the next group to expire. */
export type ExpiryStatus = "bad" | "neutral";

/** The cards: one row per expiry group with stock, in the order of `expiry_band`. */
export function bandsQuery(filters: Filters): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    expiry_band[expiry_band_no],${between(filters)}
    "packs", [Stock Lot Packs],
    "value", [Stock Lot Value],
    "status", [Stock Lot Expiry Color]
)
ORDER BY expiry_band[expiry_band_no]`;
}

export interface Band {
    expiry_band_no: number;
    packs: number | null;
    value: number | null;
    status: ExpiryStatus | null;
}

/** Expiry by store: one row per store and expiry group, and one per store over all its groups (`is_store`). */
export function storesQuery(filters: Filters): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    store_stock_lot[store],
    ROLLUPADDISSUBTOTAL(expiry_band[expiry_band_no], "is_store"),${between(filters)}
    "packs", [Stock Lot Packs],
    "value", [Stock Lot Value],
    "status", [Stock Lot Expiry Color]
)
ORDER BY store_stock_lot[store], [is_store] DESC, expiry_band[expiry_band_no]`;
}

export interface StoreBand {
    store: string;
    expiry_band_no: number | null;
    is_store: boolean;
    packs: number | null;
    value: number | null;
    status: ExpiryStatus | null;
}

/** Stock by lot: one row per product, store, lot and expiry date, the earliest date first. */
export function lotsQuery(filters: Filters): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    'item'[item_no],
    'item'[description],
    store_stock_lot[store],
    store_stock_lot[lot],
    store_stock_lot[expiry_date],
    expiry_band[expiry_band_no],${between(filters)}
    "packs", [Stock Lot Packs],
    "value", [Stock Lot Value],
    "status", [Stock Lot Expiry Color]
)
ORDER BY store_stock_lot[expiry_date], 'item'[description], store_stock_lot[lot], store_stock_lot[store], 'item'[item_no]`;
}

export interface Lot {
    item_no: string;
    description: string | null;
    store: string;
    lot: string | null;
    expiry_date: string | null;
    expiry_band_no: number;
    packs: number | null;
    value: number | null;
    status: ExpiryStatus | null;
}
