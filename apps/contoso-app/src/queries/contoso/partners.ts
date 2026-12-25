import { daxFilters, ITEM_FILTERS, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * Contoso → Partners: every customer that bought from Contoso, its payments and its balance and,
 * for a customer that is a distributor, its sales to the retailers. Every row of the sales, the
 * payments and the balances carries the customer number of Business Central, so each reads by the
 * customer; the stock and the sales to the retailers do not, so a chosen partner reads them through
 * its supply group, found by the distributor's customer number (`distributor[customer_no]`). The sales
 * are Contoso's own (`data_set_order` 1), as on Sales and Items; the sales to the retailers and
 * their number read the sell-out (2). Every value is a
 * measure of the model, and the filters of the page apply (`filters.ts`).
 */

/** Every date up to the end of the period, so the last payment shows even when the period holds none. */
const TO_PERIOD_END = "DATESBETWEEN('date'[date], BLANK(), MAX('date'[date]))";

/**
 * A measure of the retailers that bought, read with the sell-out (`data_set_order` 2). The sell-out
 * does not read by the customer, so the partners chosen count through their supply groups (`_groups`)
 * in place of the filter on the customer. The sales to the retailers need neither: `Sell-out Value`
 * finds the supply groups of the partners itself.
 */
const ofRetailers = (measure: string, filters: Filters) =>
    `CALCULATE(${measure}, TREATAS({ 2 }, data_set[data_set_order])${filters.partner.length > 0 ? ", REMOVEFILTERS(customer), _groups" : ""})`;

/** The variable `_groups` as a line of DEFINE while a partner is chosen, else nothing. */
const groupsLine = (filters: Filters) => (filters.partner.length > 0 ? `${partnerGroups(filters)}\n` : "");

/**
 * The panels at the top, over every customer. Sales: the sales against the same days last year
 * and against the plan to date; as a snapshot of the retailers, the distributors' sales to them
 * against the same days last year, the retailers that bought against the same days last year, and
 * the share of the distributors' sales sold on. Payments and balance: the
 * payments received against the same days last year, the share of what the customers could pay that
 * they paid, the balance at the end of the period against the same day last year, how much it moved since the start, by the age of
 * the open invoices, the share over 90 days, the days of sales outstanding, and the last payment up
 * to the end of the period with the days since.
 */
export function kpisQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
${groupsLine(filters)}EVALUATE
CALCULATETABLE(
    ROW(
        "sales", [Sales Value Actual Year],
        "sales_prior", [Sales Value Prior Year YTD],
        "same_days_label", [Last Year Same Days | MeasureLabel],
        "sales_index", [Index Sales Value Actual/Prior YTD],
        "sales_plan", [Sales Plan YTD],
        "sales_plan_index", [Index Sales Value Actual/Plan YTD],
        "sell_through", [Sell-through Actual Year],
        "sell_out", [Sell-out Value Actual Year],
        "sell_out_prior", [Sell-out Value Prior Year YTD],
        "sell_out_index", IndexDif([Sell-out Value Actual Year], [Sell-out Value Prior Year YTD]),
        "retailers", ${ofRetailers("[Numeric Distribution Actual Year]", filters)},
        "retailers_prior", ${ofRetailers("[Numeric Distribution Prior Year YTD]", filters)},
        "retailers_index", ${ofRetailers("[Index Numeric Distribution Actual/Prior YTD]", filters)},
        "payments", [Received Payments Actual Year],
        "payments_prior", [Received Payments Prior Year YTD],
        "payments_index", [Index Received Payments Actual/Prior YTD],
        "balance", [Balance],
        "balance_prior", PrevYear([Balance]),
        "balance_index", IndexDif([Balance], PrevYear([Balance])),
        "balance_start", [Balance At Period Start],
        "balance_change", [Balance Change],
        "in_credit", [Balance In Credit],
        "age_0_30", [Balance 0-30 Days],
        "age_31_60", [Balance 31-60 Days],
        "age_61_90", [Balance 61-90 Days],
        "age_over_90", [Balance Over 90 Days],
        "collection_rate", [Collection Rate],
        "over_90", [Over 90 Share],
        "dso", [DSO],
        "last_payment_date", CALCULATE([Last Payment Date], ${TO_PERIOD_END}),
        "last_payment_value", CALCULATE([Last Payment Value], ${TO_PERIOD_END}),
        "days_since_payment", [Days Since Last Payment]
    ),
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}
)`;
}

export interface PartnerKpis {
    sales: number | null;
    sales_prior: number | null;
    /** The name of the same days last year, as the model writes it. */
    same_days_label: string | null;
    sales_index: number | null;
    sales_plan: number | null;
    sales_plan_index: number | null;
    sell_through: number | null;
    sell_out: number | null;
    sell_out_prior: number | null;
    sell_out_index: number | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    payments: number | null;
    payments_prior: number | null;
    payments_index: number | null;
    balance: number | null;
    /** The balance on the same day last year. */
    balance_prior: number | null;
    balance_index: number | null;
    /** The balance at the end of the day before the period. */
    balance_start: number | null;
    balance_change: number | null;
    in_credit: number | null;
    age_0_30: number | null;
    age_31_60: number | null;
    age_61_90: number | null;
    age_over_90: number | null;
    collection_rate: number | null;
    over_90: number | null;
    dso: number | null;
    /** The date of the last payment, as the model gives a date. */
    last_payment_date: string | null;
    last_payment_value: number | null;
    days_since_payment: number | null;
}

/**
 * One row per customer with a sale, a sale to a retailer or a balance other than zero: the type and
 * the city, and the sales against the same days last year and against the plan to date. The sales to
 * the retailers and the balance only keep the row of a customer without a sale. The largest sales first.
 */
export function tableQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        customer[name],
        customer[customer_type],
        customer[city],
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters, undefined, "        ")},
        "sales", [Sales Value Actual Year],
        "sales_prior", [Sales Value Prior Year YTD],
        "sales_index", [Index Sales Value Actual/Prior YTD],
        "sales_plan", [Sales Plan YTD],
        "sales_plan_index", [Index Sales Value Actual/Plan YTD],
        "sell_out", [Sell-out Value Actual Year],
        "balance", [Balance]
    ),
    NOT ISBLANK([sales]) || NOT ISBLANK([sell_out]) || [balance] <> 0
)
ORDER BY [sales] DESC, [sell_out] DESC`;
}

export interface PartnerRow {
    name: string | null;
    customer_type: string | null;
    city: string | null;
    sales: number | null;
    sales_prior: number | null;
    sales_index: number | null;
    /** The plan to date; a customer without a plan line has a plan equal to its own sales, as the model defines it. */
    sales_plan: number | null;
    sales_plan_index: number | null;
    /** Read so that a distributor that only sold to retailers keeps its row. */
    sell_out: number | null;
    /** Read so that a customer that only owes keeps its row. */
    balance: number | null;
}

/** The payments of the same month last year: this month stops at the same day as today, every other month runs to its end. */
const PAYMENTS_PRIOR = "CALCULATE(PrevYear([Received Payments]), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))";

/**
 * The 12 months of this year, January to December, whatever the period: the payments received with
 * the same month last year and the change. This month runs to today, against the same days last year.
 * A month with none of the values has no row.
 */
export function yearMonthsQuery(filters: Filters): string {
    return `DEFINE
    VAR _this_year = FILTER(ALL('date'[date]), YEAR('date'[date]) = YEAR(TODAY()))
    VAR _month_end = EOMONTH(TODAY(), 0)
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _this_year,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
    "payments", [Received Payments],
    "payments_prior", ${PAYMENTS_PRIOR},
    "payments_index", IndexDif([Received Payments], ${PAYMENTS_PRIOR})
)
ORDER BY 'date'[year_month_key]`;
}

export interface PartnerYearMonth {
    year_month_key: number;
    payments: number | null;
    payments_prior: number | null;
    payments_index: number | null;
}

/**
 * Why the sales moved in the period against the same days last year: the change, the part of it
 * from more or fewer packs and the part from a different price per pack, which add up to the
 * change, and the customers that bought now and not then, and then and not now.
 */
export function bridgeQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "change", [Variance Sales Value Actual/Prior],
        "volume", [Sales Volume Effect],
        "price", [Sales Price Effect],
        "new", [Numeric Distribution New Actual Year],
        "lost", [Numeric Distribution Lost Actual Year]
    ),
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}
)`;
}

export interface PartnerBridge {
    change: number | null;
    volume: number | null;
    price: number | null;
    new: number | null;
    lost: number | null;
}

/**
 * The weeks of this year as the weekly chart splits them (`sales-weeks.ts`), each week of each month
 * from Monday (`week_month`), whatever the period: the distributors' sales to the retailers up to
 * today against the same week last year by the model's `PrevYear`, the retailers that bought against the same days last year,
 * and the share of the distributors' sales sold on. A row of the sell-out without a day stands on
 * the first day of its month, as the gold layer dates it, so it counts in the first week.
 */
export function weeksSellOutQuery(filters: Filters): string {
    return `DEFINE
    VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))
${groupsLine(filters)}EVALUATE
CALCULATETABLE(
    ADDCOLUMNS(
        SUMMARIZE('date', 'date'[month], 'date'[week_month]),
        "sell_out", [Sell-out Value Actual Year],
        "sell_out_prior", PrevYear([Sell-out Value]),
        "sell_out_index", IndexDif([Sell-out Value Actual Year], PrevYear([Sell-out Value])),
        "retailers", ${ofRetailers("[Numeric Distribution Actual Year]", filters)},
        "retailers_prior", ${ofRetailers("[Numeric Distribution Prior Year YTD]", filters)},
        "retailers_index", ${ofRetailers("[Index Numeric Distribution Actual/Prior YTD]", filters)},
        "sell_through", [Sell-through Actual Year]
    ),
    _this_year,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}
)
ORDER BY 'date'[month], 'date'[week_month]`;
}

export interface PartnerSellOutWeek {
    month: number;
    week_month: number;
    sell_out: number | null;
    sell_out_prior: number | null;
    sell_out_index: number | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    sell_through: number | null;
}

/** The supply groups of the partners chosen, as the variable `_groups`: none for a partner that is no distributor. */
function partnerGroups(filters: Filters): string {
    return `    VAR _groups = CALCULATETABLE(
        VALUES(distributor[supply_group]),
        TREATAS(CALCULATETABLE(VALUES(customer[customer_no])${daxFilters(filters, ["partner"], "            ")}), distributor[customer_no])
    )`;
}

/** The distributors' stock today in euro: the packs of each item at the price of its card, without VAT and before discount, from two measures of the model. */
const STOCK_VALUE = "SUMX(VALUES('item'[item_no]), [Distributor Stock Packs] * [Card Unit Price])";

/**
 * The distributors' stock today in one row, whatever the period: the value, the days it lasts and the
 * day of the last count, blank when no count is sent. The filters on the items apply. The partners
 * chosen keep only their own supply groups and are no filter on the customer, which would empty the
 * sell-out that the stock since the count reads; a partner that is no distributor leaves no group.
 */
export function stockQuery(filters: Filters): string {
    const groups = filters.partner.length > 0;
    return `${groups ? `DEFINE\n${partnerGroups(filters)}\n` : ""}EVALUATE
CALCULATETABLE(
    ROW(
        "value", ${STOCK_VALUE},
        "cover_days", [Distributor Stock Cover Days],
        "count_date", CALCULATE(MAX(stock[count_date]), REMOVEFILTERS('item'))
    )${groups ? ",\n    _groups" : ""}${daxFilters(filters, ITEM_FILTERS)}
)`;
}

export interface PartnerStock {
    value: number | null;
    cover_days: number | null;
    count_date: unknown;
}

/** The sell-out in the period, of every distributor or of the supply groups of the partners chosen, with the filters on the items: the filter arguments of the two queries below. */
function retailerSales(filters: Filters): string {
    return `    _period,
    TREATAS({ 2 }, data_set[data_set_order])${filters.partner.length > 0 ? ",\n    _groups" : ""}${daxFilters(filters, ITEM_FILTERS)}`;
}

/**
 * The sales to the retailers and the number of products sold, against the same days last year, of every distributor, or of the
 * partners chosen with the distributors of their supply groups, named in `members`, the supplier
 * first. `started` names the distributors whose first sell-out is of this year, with `started_date`
 * the first of those days: their sales have nothing to compare with. A partner that is no
 * distributor leaves every value blank.
 */
export function retailerQuery(period: Period, filters: Filters): string {
    const groups = filters.partner.length > 0;
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
${groupsLine(filters)}    VAR _members = CALCULATETABLE(SUMMARIZE(distributor, distributor[distributor], distributor[supply_group])${groups ? ", _groups" : ""})
    VAR _started = FILTER(
        ADDCOLUMNS(_members, "@first", CALCULATE(MIN(sell_out[date]))),
        [@first] >= DATE(YEAR(TODAY()), 1, 1)
    )
EVALUATE
CALCULATETABLE(
    ROW(
        "members", CONCATENATEX(_members, distributor[distributor], " + ", distributor[distributor] = distributor[supply_group], DESC, distributor[distributor], ASC),
        "value", [Sales Value Actual Year],
        "value_prior", [Sales Value Prior Year YTD],
        "value_index", [Index Sales Value Actual/Prior YTD],
        "products", [Products Count Actual Year],
        "products_prior", [Products Count Prior Year YTD],
        "started", CONCATENATEX(_started, distributor[distributor], ", "),
        "started_date", MINX(_started, [@first])
    ),
${retailerSales(filters)}
)`;
}

export interface RetailerSales {
    members: string | null;
    value: number | null;
    value_prior: number | null;
    value_index: number | null;
    products: number | null;
    products_prior: number | null;
    started: string | null;
    started_date: unknown;
}

/** The five products whose sales rose the most and the five that fell the most against the same days last year, under the filter arguments given. */
function productMovers(period: Period, groups: string, args: string): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
${groups}    VAR _all = CALCULATETABLE(
        ADDCOLUMNS(
            VALUES('item'[description]),
            "value", [Sales Value Actual Year],
            "value_prior", [Sales Value Prior Year YTD],
            "change", [Sales Value Actual Year] - [Sales Value Prior Year YTD]
        ),
${args}
    )
EVALUATE
UNION(
    TOPN(5, FILTER(_all, [change] > 0), [change], DESC, 'item'[description], ASC),
    TOPN(5, FILTER(_all, [change] < 0), [change], ASC, 'item'[description], ASC)
)
ORDER BY [change] DESC`;
}

/** The products that moved the sales to the retailers the most, of every distributor or of the chosen one. */
export function retailerMoversQuery(period: Period, filters: Filters): string {
    return productMovers(period, groupsLine(filters), retailerSales(filters));
}

/** The products that moved Contoso's own sales the most, for a partner that is no distributor. */
export function salesMoversQuery(period: Period, filters: Filters): string {
    return productMovers(period, "", `    _period,\n    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}`);
}

export interface ProductMover {
    description: string | null;
    value: number | null;
    value_prior: number | null;
    change: number | null;
}
