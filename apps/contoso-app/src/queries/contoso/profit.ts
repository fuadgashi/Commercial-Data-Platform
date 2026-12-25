import { daxFilters, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * Contoso → Profit: how Contoso's own sales (`data_set_order` 1) become gross profit, and why the
 * gross profit moved against the same days last year. Every amount is excl. VAT. Every value is a
 * measure of the model, the prior year by its `PrevYear` under the date filter of the period, and the
 * filters of the page apply (`filters.ts`).
 */

/** A measure as three columns: the period, the same days last year and the change. */
const compared = (name: string, measure: string) => `        "${name}", ${measure},
        "${name}_prior", PrevYear(${measure}),
        "${name}_index", IndexDif(${measure}, PrevYear(${measure}))`;

/**
 * The calculation in one row: the list value, the invoice discount, the net sales, the cost and the
 * gross profit with its margin; and the discount in its two parts, on the invoice and by credit note,
 * with the total and its share of the list value. A credit note carries no product, so under a filter
 * on the items the credit notes and the total do not hold and the page shows the invoice discount alone.
 */
export function kpisQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
${compared("list", "[Sales Value ex VAT]")},
${compared("net", "[Sales Net Value]")},
${compared("cost", "[Sales Cost]")},
${compared("profit", "[Gross Profit]")},
${compared("margin", "[Gross Margin]")},
${compared("invoice_discount", "[Invoice Discount]")},
${compared("invoice_share", "[Invoice Discount Share]")},
${compared("credit_notes", "[Credit Notes]")},
${compared("discount", "[Total Discount]")},
${compared("discount_share", "[Discount Share]")}
    ),
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}
)`;
}

type Compared<K extends string> = Record<K | `${K}_prior` | `${K}_index`, number | null>;
export type ProfitKpis = Compared<
    "list" | "net" | "cost" | "profit" | "margin" | "invoice_discount" | "invoice_share" | "credit_notes" | "discount" | "discount_share"
>;

/**
 * Why the gross profit moved against the same days last year: the change and the model's five effects,
 * which add up to it. The effects are blank when the same days last year hold no sale.
 */
export function driversQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "change", [Variance Gross Profit Actual/Prior],
        "volume", [Profit Bridge Volume],
        "mix", [Profit Bridge Mix],
        "list", [Profit Bridge List Price],
        "discount", [Profit Bridge Discount],
        "cost", [Profit Bridge Unit Cost]
    ),
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)}
)`;
}

export const DRIVERS = ["volume", "mix", "list", "discount", "cost"] as const;
export type Driver = (typeof DRIVERS)[number];
export type ProfitDrivers = Record<"change" | Driver, number | null>;

/** A measure in the same month last year: this month stops at the same day as today, every other month runs to its end. */
const sameDaysPrior = (measure: string) => `CALCULATE(PrevYear(${measure}), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))`;

/**
 * The 12 months of this year, whatever the period: the gross profit and the margin, each with the same
 * month last year. This month runs to today, against the same days last year.
 */
export function monthsQuery(filters: Filters): string {
    return `DEFINE
    VAR _this_year = FILTER(ALL('date'[date]), YEAR('date'[date]) = YEAR(TODAY()))
    VAR _month_end = EOMONTH(TODAY(), 0)
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _this_year,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
    "profit", [Gross Profit],
    "profit_prior", ${sameDaysPrior("[Gross Profit]")},
    "profit_index", IndexDif([Gross Profit], ${sameDaysPrior("[Gross Profit]")}),
    "margin", [Gross Margin],
    "margin_prior", ${sameDaysPrior("[Gross Margin]")},
    "margin_index", IndexDif([Gross Margin], ${sameDaysPrior("[Gross Margin]")})
)
ORDER BY 'date'[year_month_key]`;
}

export interface ProfitMonth {
    year_month_key: number;
    profit: number | null;
    profit_prior: number | null;
    profit_index: number | null;
    margin: number | null;
    margin_prior: number | null;
    margin_index: number | null;
}

/** What a row of the table is: a product or a partner. */
export type RowKind = "item" | "partner";

const ROW_COLUMN: Record<RowKind, string> = { item: "'item'[description]", partner: "customer[name]" };

/**
 * One row per product or per partner with a net sale or a gross profit in the period or in the same
 * days last year: the net sales, the gross profit and the margin, each against the same days last year.
 * The largest gross profit first.
 */
export function tableQuery(kind: RowKind, period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${ROW_COLUMN[kind]},
            _period,
            TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters, undefined, "            ")},
            "@net", [Sales Net Value],
            "@net_prior", PrevYear([Sales Net Value]),
            "@profit", [Gross Profit],
            "@profit_prior", PrevYear([Gross Profit]),
            "@profit_index", IndexDif([Gross Profit], PrevYear([Gross Profit])),
            "@margin", [Gross Margin],
            "@margin_prior", PrevYear([Gross Margin]),
            "@margin_index", IndexDif([Gross Margin], PrevYear([Gross Margin]))
        ),
        NOT ISBLANK([@net]) || NOT ISBLANK([@net_prior])
    ),
    "name", ${ROW_COLUMN[kind]},
    "net", [@net],
    "net_prior", [@net_prior],
    "profit", [@profit],
    "profit_prior", [@profit_prior],
    "profit_index", [@profit_index],
    "margin", [@margin],
    "margin_prior", [@margin_prior],
    "margin_index", IF([@net] > 0 && [@net_prior] > 0, [@margin_index])
)
ORDER BY [profit] DESC`;
}

export interface ProfitRow {
    name: string | null;
    net: number | null;
    net_prior: number | null;
    profit: number | null;
    profit_prior: number | null;
    profit_index: number | null;
    margin: number | null;
    margin_prior: number | null;
    /** The change of the margin in percent; blank unless both years hold net sales above zero, as returns alone give no margin to compare. */
    margin_index: number | null;
}

/**
 * The five products, or the five partners, whose gross profit rose the most and the five whose gross
 * profit fell the most against the same days last year, in the columns of `ProductMover` (`partners.ts`).
 */
export function moversQuery(kind: RowKind, period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _all = CALCULATETABLE(
        SELECTCOLUMNS(
            VALUES(${ROW_COLUMN[kind]}),
            "description", ${ROW_COLUMN[kind]},
            "value", [Gross Profit],
            "value_prior", PrevYear([Gross Profit]),
            "change", [Variance Gross Profit Actual/Prior]
        ),
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters, undefined, "        ")}
    )
EVALUATE
UNION(
    TOPN(5, FILTER(_all, [change] > 0), [change], DESC, [description], ASC),
    TOPN(5, FILTER(_all, [change] < 0), [change], ASC, [description], ASC)
)
ORDER BY [change] DESC`;
}
