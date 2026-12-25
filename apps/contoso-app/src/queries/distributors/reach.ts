import { daxText, type Filters } from "../contoso/filters";
import { daxPeriod, type Period } from "../contoso/period";
import { itemFilters, SELL_OUT } from "./overview";

/**
 * Distributors → Reach: how widely the retailers buy and how widely the products sell, from the sell-out, in
 * value. Every figure is a measure of the model: the bands of the retailers (`retailer_band`) and of the products
 * (`product_band`) and the rules of the new products, of the products that could reach more retailers and of the
 * concentration live in the model, never here.
 */
const ARGS = (filters: Filters, indent = "    ") => `${SELL_OUT}${itemFilters(filters, indent)}`;

/** The figures at the top of the page: the retailers and the products, each with the same days last year where the model has it. */
export function kpisQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "retailers", [Numeric Distribution Actual Year],
        "retailers_prior", [Numeric Distribution Prior Year YTD],
        "retailers_index", [Index Numeric Distribution Actual/Prior YTD],
        "retailers_new", [Numeric Distribution New Actual Year],
        "retailers_lost", [Numeric Distribution Lost Actual Year],
        "products_per_retailer", [Products per Customer Actual Year],
        "products_per_retailer_prior", [Products per Customer Prior Year YTD],
        "products_per_retailer_index", [Index Products per Customer Actual/Prior YTD],
        "sales_per_retailer", [Sales Value per Customer Actual Year],
        "sales_per_retailer_prior", [Sales Value per Customer Prior Year YTD],
        "sales_per_retailer_index", [Index Sales Value per Customer Actual/Prior YTD],
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year YTD],
        "products_index", [Index Products Count Actual/Prior YTD],
        "retailers_per_product", [Customers per Product Actual Year],
        "retailers_per_product_share", [Customers per Product Share Actual Year],
        "retailers_per_product_share_index", [Index Customers per Product Share Actual/Prior YTD],
        "retailers_known", [Retailers Known],
        "products_known", [Products Known]
    ),
    _period,
    ${ARGS(filters)}
)`;
}

export interface ReachKpis {
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    /** The retailers that bought in the period and not in the same days last year. */
    retailers_new: number | null;
    /** The retailers that bought in the same days last year and not in the period. */
    retailers_lost: number | null;
    products_per_retailer: number | null;
    products_per_retailer_prior: number | null;
    products_per_retailer_index: number | null;
    sales_per_retailer: number | null;
    sales_per_retailer_prior: number | null;
    sales_per_retailer_index: number | null;
    products: number | null;
    products_prior: number | null;
    products_index: number | null;
    retailers_per_product: number | null;
    /** The share of the retailers that buy that a product reaches on average. */
    retailers_per_product_share: number | null;
    retailers_per_product_share_index: number | null;
    /** The bases of the coverage in Sales: every known retailer, and every known product. */
    retailers_known: number | null;
    products_known: number | null;
}

/** The groups of `retailer_band`: the share of the months bought in, the change against last year, the products bought. */
export type RetailerBandGroup = 1 | 2 | 3;

/** The retailers in each band of the three groups, with their sales and the change of their sales against last year. */
export function retailerBandsQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    retailer_band[group],
    retailer_band[sort],
    retailer_band[band],
    _period,
    ${ARGS(filters)},
    "retailers", [Retailers in Band],
    "sales", [Sales Value in Band],
    "change", [Sales Value Change in Band]
)
ORDER BY retailer_band[group], retailer_band[sort]`;
}

export interface RetailerBand {
    group: RetailerBandGroup;
    /** The order of the band, and its key for the side panel. */
    sort: number;
    band: string;
    retailers: number | null;
    sales: number | null;
    change: number | null;
}

/** The retailers of one band, the largest first, through the model's `CustomersInBand`, with the name from `retailer`. */
export function bandRetailersQuery(period: Period, filters: Filters, group: RetailerBandGroup, sort: number): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _low = CALCULATE(MIN(retailer_band[low]), retailer_band[sort] = ${sort})
    VAR _high = CALCULATE(MAX(retailer_band[high]), retailer_band[sort] = ${sort})
EVALUATE
CALCULATETABLE(
    SELECTCOLUMNS(
        CustomersInBand(${group}, _low, _high),
        "outlet_key", [@key],
        "name", LOOKUPVALUE(retailer[name], retailer[tax_no], VALUE([@key])),
        "sales", [@value],
        "prior", [@prior],
        "metric", [@metric]
    ),
    _period,
    ${ARGS(filters)}
)
ORDER BY [sales] DESC, [outlet_key]`;
}

export interface BandRetailer {
    /** The tax number: the key of the row, never shown. */
    outlet_key: string;
    name: string | null;
    sales: number | null;
    prior: number | null;
    /** The figure of the band: the share of the months, the change, or the products bought. */
    metric: number | null;
}

/** The retailers won and lost against the same days last year, the largest first, by the key of the sell-out. */
export function movedRetailersQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        sell_out[outlet_key],
        retailer[name],
        _period,
        ${ARGS(filters, "        ")},
        "won", [Numeric Distribution New Actual Year],
        "lost", [Numeric Distribution Lost Actual Year],
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD]
    ),
    NOT ISBLANK(sell_out[outlet_key]) && ([won] > 0 || [lost] > 0)
)
ORDER BY [sales] DESC, [prior] DESC, sell_out[outlet_key]`;
}

export interface MovedRetailer {
    outlet_key: string;
    name: string | null;
    won: number | null;
    lost: number | null;
    sales: number | null;
    prior: number | null;
}

/** Sales: every named retailer with sales this year or to the same day last year, the largest first, by the key of the sell-out. */
export function retailerSalesQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        sell_out[outlet_key],
        retailer[name],
        _period,
        ${ARGS(filters, "        ")},
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year YTD],
        "products_index", [Index Products Count Actual/Prior YTD],
        "coverage", [Products Coverage Actual Year]
    ),
    NOT ISBLANK(sell_out[outlet_key]) && ([sales] > 0 || [prior] > 0)
)
ORDER BY [sales] DESC, [prior] DESC, sell_out[outlet_key]`;
}

export interface RetailerSales {
    outlet_key: string;
    name: string | null;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    products: number | null;
    products_prior: number | null;
    products_index: number | null;
    /** The products it bought over every known product. */
    coverage: number | null;
}

/** Concentration: how much of the sales stays with few retailers and few products. */
export function concentrationQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "top10_retailers", [Top 10 Percent Customers Share Actual Year],
        "top20_retailers", [Top 20 Percent Customers Share Actual Year],
        "eighty_count", [Retailers Eighty Percent Count Actual Year],
        "eighty_share", [Retailers Eighty Percent Share Actual Year],
        "top3_products", [Top 3 Products Share Actual Year],
        "top10_products", [Top 10 Products Share Actual Year]
    ),
    _period,
    ${ARGS(filters)}
)`;
}

export type Concentration = Record<"top10_retailers" | "top20_retailers" | "eighty_count" | "eighty_share" | "top3_products" | "top10_products", number | null>;

/** The retailers that bought in each month of this year and of last year, whatever the period. */
export function monthsQuery(filters: Filters): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    'date'[month],
    'date'[month_name],
    DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31)),
    ${ARGS(filters)},
    "retailers", [Numeric Distribution Actual Year],
    "prior", [Numeric Distribution Prior Year],
    "index", [Index Numeric Distribution Actual/Prior]
)
ORDER BY 'date'[month]`;
}

export interface RetailerMonth {
    month: number;
    month_name: string;
    retailers: number | null;
    prior: number | null;
    /** The change of this year's retailers against last year's month. */
    index: number | null;
}

/** The products in each band of the share of the retailers that buy them (`product_band`), with their sales. */
export function productBandsQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    product_band[sort],
    product_band[retailer_reach],
    _period,
    ${ARGS(filters)},
    "products", [Products in Band],
    "sales", [Sales Value in Product Band]
)
ORDER BY product_band[sort]`;
}

export interface ProductBand {
    sort: number;
    retailer_reach: string;
    products: number | null;
    sales: number | null;
}

/** The products of one reach band, the widest first, through the model's `ProductsInReachBand`. */
export function bandProductsQuery(period: Period, filters: Filters, sort: number): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _low = CALCULATE(MIN(product_band[low]), product_band[sort] = ${sort})
    VAR _high = CALCULATE(MAX(product_band[high]), product_band[sort] = ${sort})
EVALUATE
CALCULATETABLE(
    SELECTCOLUMNS(
        ProductsInReachBand(_low, _high),
        "item_no", 'item'[item_no],
        "description", LOOKUPVALUE('item'[description], 'item'[item_no], 'item'[item_no]),
        "reach", [@reach],
        "sales", [@value]
    ),
    _period,
    ${ARGS(filters)}
)
ORDER BY [reach] DESC, [sales] DESC, [item_no]`;
}

export interface BandProduct {
    item_no: string;
    description: string | null;
    reach: number | null;
    sales: number | null;
}

/**
 * Every product with sales this year or last, with its reach, its sales per retailer that bought it, and the model's
 * marks: new (`Products New Actual Year`), could reach more (`Products Could Reach More Actual Year`) and the retailers
 * that stopped buying it (`Numeric Distribution Lost Actual Year`). The three cards of the products read these marks.
 */
export function productsQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    'item'[item_no],
    'item'[description],
    _period,
    ${ARGS(filters)},
    "retailers", [Numeric Distribution Actual Year],
    "retailers_prior", [Numeric Distribution Prior Year YTD],
    "retailers_index", [Index Numeric Distribution Actual/Prior YTD],
    "coverage", [Coverage Actual Year],
    "reach", [Numeric Distribution Share Actual Year],
    "sales_per_retailer", [Sales Value per Customer Actual Year],
    "sales", [Sales Value Actual Year],
    "prior", [Sales Value Prior Year YTD],
    "prior_index", [Index Sales Value Actual/Prior YTD],
    "plan", [Sales Plan YTD],
    "plan_index", [Index Sales Value Actual/Plan YTD],
    "lost", [Numeric Distribution Lost Actual Year],
    "new", [Products New Actual Year],
    "more", [Products Could Reach More Actual Year]
)
ORDER BY [sales] DESC, 'item'[description], 'item'[item_no]`;
}

export interface ReachProduct {
    item_no: string;
    description: string | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    /** The retailers that bought it over every known retailer. */
    coverage: number | null;
    reach: number | null;
    sales_per_retailer: number | null;
    sales: number | null;
    /** The sales to the same day last year, and the change against them. */
    prior: number | null;
    prior_index: number | null;
    /** The plan to date, and the change of the sales against it. */
    plan: number | null;
    plan_index: number | null;
    lost: number | null;
    /** 1 for a new product. */
    new: number | null;
    /** 1 for a product that could reach more retailers. */
    more: number | null;
}

/** The retailers of one product, the largest first: those that bought it, and those that bought it last year and stopped. */
export function productRetailersQuery(period: Period, filters: Filters, item: string): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        sell_out[outlet_key],
        retailer[name],
        _period,
        ${ARGS(filters, "        ")},
        TREATAS({ ${daxText(item)} }, 'item'[item_no]),
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "lost", [Numeric Distribution Lost Actual Year]
    ),
    NOT ISBLANK(sell_out[outlet_key])
)
ORDER BY [sales] DESC, [prior] DESC, sell_out[outlet_key]`;
}

export interface ProductRetailer {
    outlet_key: string;
    name: string | null;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    /** 1 when the retailer bought the product in the same days last year and not in the period. */
    lost: number | null;
}
