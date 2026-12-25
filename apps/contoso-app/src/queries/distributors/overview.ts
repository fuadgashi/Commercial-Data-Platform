import { daxFilters, daxText, ITEM_FILTERS, type Filters } from "../contoso/filters";
import { daxPeriod, type Period } from "../contoso/period";
import type { ValueWeek } from "../contoso/sales-weeks";

/**
 * Distributors → Overview: the distributors' sales to the retailers (the sell-out,
 * `data_set_order` 2) and their stock. The filters on the items apply; the partner filter of the
 * Contoso tabs does not, as the page lists every distributor itself.
 */
export const SELL_OUT = "TREATAS({ 2 }, data_set[data_set_order])";
const THIS_YEAR = "DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), TODAY())";

export const itemFilters = (filters: Filters, indent?: string) => daxFilters(filters, ITEM_FILTERS, indent);
/** The chosen distributor as a filter argument; nothing when none is chosen. */
const ofDistributor = (name: string | null) => (name === null ? "" : `,\n    TREATAS({ ${daxText(name)} }, distributor[distributor])`);

/** The sales in value, in euro, or in packs. */
export type Unit = "value" | "packs";

const PLAN_PACKS = "[Sales Plan Quantity YTD]";
/**
 * The sales of a row in each unit: this year, the same days last year, the plan to date, the two changes and the two
 * differences, and for the weeks last year and the plan of the whole week. In packs the model's functions over
 * `Sales Quantity` and `Sales Plan Quantity`, as `contoso/items-table.ts` and `contoso/sales-weeks.ts`.
 */
export const FIGURES: Record<Unit, { sales: string; prior: string; prior_index: string; plan: string; plan_index: string; plan_gap: string; prior_gap: string; prior_full: string; plan_full: string }> = {
    value: {
        sales: "[Sales Value Actual Year]",
        prior: "[Sales Value Prior Year YTD]",
        prior_index: "[Index Sales Value Actual/Prior YTD]",
        plan: "[Sales Plan YTD]",
        plan_index: "[Index Sales Value Actual/Plan YTD]",
        plan_gap: "[Variance Sales Value Actual/Plan YTD]",
        prior_gap: "[Variance Sales Value Actual/Prior YTD]",
        prior_full: "[Sales Value Prior Year]",
        plan_full: "[Sales Plan]",
    },
    packs: {
        sales: "[Sales Quantity Actual Year]",
        prior: "[Sales Quantity Prior Year YTD]",
        prior_index: "[Index Sales Quantity Actual/Prior YTD]",
        plan: PLAN_PACKS,
        plan_index: `IndexDif([Sales Quantity Actual Year], ${PLAN_PACKS})`,
        plan_gap: `IF(ISBLANK(${PLAN_PACKS}), BLANK(), ValueVariance([Sales Quantity Actual Year], ${PLAN_PACKS}))`,
        prior_gap: "ValueVariance([Sales Quantity Actual Year], [Sales Quantity Prior Year YTD])",
        prior_full: "PrevYear([Sales Quantity])",
        plan_full: "[Sales Plan Quantity]",
    },
};

/** The measures of a row of the sales card, by distributor, by agent or by field representative, in the unit chosen. */
export const rowMeasures = (unit: Unit = "value") => `"sales", ${FIGURES[unit].sales},
    "prior", ${FIGURES[unit].prior},
    "prior_index", ${FIGURES[unit].prior_index},
    "plan", ${FIGURES[unit].plan},
    "plan_index", ${FIGURES[unit].plan_index},
    "products", [Products Count Actual Year],
    "retailers", [Numeric Distribution Actual Year],
    "retailers_prior", [Numeric Distribution Prior Year YTD],
    "retailers_index", [Index Numeric Distribution Actual/Prior YTD]`;
/** The measures of a row of the sales card in value. */
export const ROW_MEASURES = rowMeasures();

/** One row per distributor with sales, sales of the same days last year or a plan, and one row of the total (`is_total`). */
export function salesQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    ROLLUPADDISSUBTOTAL(distributor[distributor], "is_total"),
    _period,
    ${SELL_OUT}${itemFilters(filters)},
    ${ROW_MEASURES},
    "share", [Sales Value Actual Year Distributor Share]
)
ORDER BY [is_total], [sales] DESC`;
}

/** A row of the sales card, with its name in the column that the query groups by. */
export interface SalesRow {
    distributor?: string | null;
    agent?: string | null;
    fieldrep?: string | null;
    is_total: boolean;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    plan: number | null;
    plan_index: number | null;
    /** The share of the sales of all distributors; the rows by agent and by representative have none. */
    share?: number | null;
    products: number | null;
    /** The retailers the file names; blank for a file that names none. */
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
}

/**
 * The weeks of this year by month, whatever the period, for the chart of the sales: as
 * `contoso/sales-weeks.ts`, for the sell-out of every distributor or of the chosen one, with the retailers of each week.
 */
export function weeksQuery(filters: Filters, distributor: string | null = null): string {
    return weeksOf(filters, ofDistributor(distributor));
}

/** The same weeks under the filter arguments of `args`, each led by a comma, in the unit chosen. */
export function weeksOf(filters: Filters, args: string, unit: Unit = "value"): string {
    const f = FIGURES[unit];
    return `DEFINE
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE('date', 'date'[month], 'date'[month_name], 'date'[week_month]),
        "from", CALCULATE(MIN('date'[date])),
        "to", CALCULATE(MAX('date'[date])),
        "sales", ${f.sales},
        "prior", ${f.prior_full},
        "prior_days", ${f.prior},
        "sales_index", ${f.prior_index},
        "plan", ${f.plan_full},
        "plan_days", ${f.plan},
        "plan_index", ${f.plan_index},
        "products", [Products Count Actual Year],
        "retailers", [Numeric Distribution Actual Year],
        "retailers_prior", [Numeric Distribution Prior Year YTD],
        "retailers_index", [Index Numeric Distribution Actual/Prior YTD]
    ),
    _this_year,
    ${SELL_OUT}${args}${itemFilters(filters)}
)
ORDER BY 'date'[month], 'date'[week_month]`;
}

export interface DistributorWeek extends ValueWeek {
    products: number | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
}

/**
 * The stock today, whatever the period: one row per supply group, as the model counts the stock of a
 * distributor together with the one it supplies, and one row of the total (`is_total`). `members`
 * names the distributors of the group. A group that sends no count has no packs.
 */
export function stockQuery(filters: Filters): string {
    return `EVALUATE
SUMMARIZECOLUMNS(
    ROLLUPADDISSUBTOTAL(distributor[supply_group], "is_total"),
    ${SELL_OUT}${itemFilters(filters)},
    "packs", [Distributor Stock Packs],
    "products", [Distributor Stock Products Count],
    "cover", [Distributor Stock Cover Days],
    "count_date", CALCULATE(MAX(stock[count_date]), REMOVEFILTERS('item')),
    "members", CONCATENATEX(VALUES(distributor[distributor]), distributor[distributor], " + ", distributor[distributor])
)
ORDER BY [is_total], [packs] DESC`;
}

export interface GroupStock {
    supply_group: string | null;
    is_total: boolean;
    packs: number | null;
    products: number | null;
    cover: number | null;
    count_date: string | null;
    members: string | null;
}

/** The stock of each product today, of one supply group or of all, the largest first; by item number, as the model counts the products, since two can share a name. */
export function stockItemsQuery(group: string | null, filters: Filters): string {
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'item'[item_no],
        'item'[description],
        ${SELL_OUT}${group === null ? "" : `,\n        TREATAS({ ${daxText(group)} }, distributor[supply_group])`}${itemFilters(filters, "        ")},
        "packs", [Distributor Stock Packs],
        "cover", [Distributor Stock Cover Days]
    ),
    [packs] > 0
)
ORDER BY [packs] DESC, 'item'[description], 'item'[item_no]`;
}

export interface StockItem {
    item_no: string;
    description: string | null;
    packs: number | null;
    cover: number | null;
}

/** The causes of the change, in the order of the report's card, each with its measure. */
const CAUSE_MEASURES = {
    units: "Sell-out Bridge Units",
    added: "Sell-out Bridge Added Products",
    new_products: "Sell-out Bridge New Products",
    new_retailers: "Sell-out Bridge New Retailers",
    stopped: "Sell-out Bridge Stopped",
    no_retailer: "Sell-out Bridge No Retailer",
    price: "Sell-out Bridge Price",
} as const;

export type Cause = keyof typeof CAUSE_MEASURES;
export const CAUSES = Object.keys(CAUSE_MEASURES) as Cause[];

/** Where the change against the same days last year comes from: the model's seven causes, which add up to it, of every distributor or of the chosen one. */
export function growthQuery(period: Period, filters: Filters, distributor: string | null = null): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "change", [Variance Sales Value Actual/Prior YTD],
        "prior", [Sales Value Prior Year YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
${CAUSES.map((c) => `        "${c}", [${CAUSE_MEASURES[c]}]`).join(",\n")}
    ),
    _period,
    ${SELL_OUT}${ofDistributor(distributor)}${itemFilters(filters)}
)`;
}

export type Growth = Record<"change" | "prior" | "prior_index" | Cause, number | null>;

/** The retailers by the number of distributors they buy from, this year to date whatever the period. */
export function sharedQuery(filters: Filters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "one", [Retailers One Distributor Count],
        "two", [Retailers Two Distributors Count],
        "three", [Retailers Three Distributors Count]
    ),
    ${THIS_YEAR},
    ${SELL_OUT}${itemFilters(filters)}
)`;
}

export type SharedKey = "one" | "two" | "three";
export type Shared = Record<SharedKey, number | null>;

const SHARED_TEST: Record<SharedKey, string> = { one: "= 1", two: "= 2", three: ">= 3" };

/**
 * Every retailer of one group, the largest first, with the distributors each buys from, this year to
 * date: by the key of the sell-out, as the model counts them, so a retailer that the table of the
 * retailers lacks stays in the list, without a name.
 */
export function sharedListQuery(key: SharedKey, filters: Filters): string {
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        sell_out[outlet_key],
        retailer[name],
        ${THIS_YEAR},
        ${SELL_OUT}${itemFilters(filters, "        ")},
        "sales", [Sales Value Actual Year],
        "count", [Distributors Count Actual Year],
        "names", CONCATENATEX(FILTER(VALUES(distributor[distributor]), [Sales Value Actual Year] > 0), distributor[distributor], ", ", [Sales Value Actual Year], DESC)
    ),
    NOT ISBLANK(sell_out[outlet_key]) && [count] ${SHARED_TEST[key]}
)
ORDER BY [sales] DESC, sell_out[outlet_key]`;
}

export interface SharedRetailer {
    /** The tax number: the key of the row, never shown. */
    outlet_key: string;
    name: string | null;
    sales: number | null;
    count: number | null;
    names: string | null;
}

/** How complete and how recent the file of each distributor is, every product, this year to date whatever the period. */
export const filesQuery = `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        distributor[distributor],
        ${THIS_YEAR},
        ${SELL_OUT},
        "sales", [Sales Value Actual Year],
        "complete", [Sell-out File Complete],
        "monthly", [Sell-out File Monthly],
        "named", [Sales Value With Customer Share Actual Year],
        "latest", CALCULATE([Last Sale Date], REMOVEFILTERS('date')),
        "days_since", CALCULATE([Days Since Last Sale], REMOVEFILTERS('date'))
    ),
    NOT ISBLANK([sales])
)
ORDER BY [sales] DESC`;

export interface DistributorFile {
    distributor: string | null;
    sales: number | null;
    /** 1 when the model counts the file as complete. */
    complete: number | null;
    /** 1 when the file has one date a month. */
    monthly: number | null;
    named: number | null;
    latest: string | null;
    days_since: number | null;
}
