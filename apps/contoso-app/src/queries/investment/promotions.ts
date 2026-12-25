import { daxFilters, ITEM_FILTERS, type Filters } from "../contoso/filters";
import { daxDate, daxPeriod, type Period } from "../contoso/period";

/**
 * Investment → Promotions: whether the promotions are paid as they are given, and where they go, as the report's
 * `Promotions` page counts them (docs/business-rules.md, Promotions). The calculated discount comes from the
 * sell-out and the promotions' steps; the paid discount is the commercial credit notes of the kind that pays the
 * promotions. Every query reads the period as the date filter and the filters on the items: the partner does not apply,
 * as the calculated discount stays with the distributor and the paid one with the customer. Every amount, every rate and
 * every change is a measure of the model.
 */
const OWN_SALES = "TREATAS({ 1 }, data_set[data_set_order])";

const itemFilters = (filters: Filters, indent = "    ") => daxFilters(filters, ITEM_FILTERS, indent);

/**
 * The figures of the period: the sell-out the promotions cover and its share of the sell-out of their days, the discount
 * the steps give and its rate, the discount the credit notes pay and its rate, and the difference with its change; each
 * amount also on the same days last year with its change, for the calculation in the side panels.
 */
export function figuresQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
        "sales", [Promotion Sales],
        "sales_share", [Promotion Sales Share],
        "calculated", [Promotion Discount Calculated],
        "rate", [Promotion Discount Calculated Rate],
        "paid", [Promotion Discount Paid],
        "paid_rate", [Promotion Discount Paid Rate],
        "variance", [Variance Promotion Discount Paid/Calculated],
        "index", [Index Promotion Discount Paid/Calculated],
        "sales_prior", PrevYear([Promotion Sales]),
        "sales_index", IndexDif([Promotion Sales], PrevYear([Promotion Sales])),
        "calculated_prior", PrevYear([Promotion Discount Calculated]),
        "calculated_index", IndexDif([Promotion Discount Calculated], PrevYear([Promotion Discount Calculated])),
        "paid_prior", PrevYear([Promotion Discount Paid]),
        "paid_index", IndexDif([Promotion Discount Paid], PrevYear([Promotion Discount Paid])),
        "variance_prior", PrevYear([Variance Promotion Discount Paid/Calculated])
    ),
    _period,
    ${OWN_SALES}${itemFilters(filters)}
)`;
}

export interface Figures {
    sales: number | null;
    sales_share: number | null;
    calculated: number | null;
    rate: number | null;
    paid: number | null;
    paid_rate: number | null;
    variance: number | null;
    index: number | null;
    sales_prior: number | null;
    sales_index: number | null;
    calculated_prior: number | null;
    calculated_index: number | null;
    paid_prior: number | null;
    paid_index: number | null;
    variance_prior: number | null;
}

/** The months of this year up to today: the discount calculated and the discount paid, with the difference and its change. */
export function monthsQuery(filters: Filters): string {
    return `DEFINE
    VAR _this_year = FILTER(ALL('date'[date]), YEAR('date'[date]) = YEAR(TODAY()) && 'date'[date] <= TODAY())
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _this_year,
    ${OWN_SALES}${itemFilters(filters)},
    "calculated", [Promotion Discount Calculated],
    "paid", [Promotion Discount Paid],
    "variance", [Variance Promotion Discount Paid/Calculated],
    "index", [Index Promotion Discount Paid/Calculated]
)
ORDER BY 'date'[year_month_key]`;
}

export interface Month {
    year_month_key: number;
    calculated: number | null;
    paid: number | null;
    variance: number | null;
    index: number | null;
}

/**
 * Each distributor of the period with a calculated or a paid discount: both, the difference and its change, the largest
 * difference either way first. A credit note goes to the distributor, so the two meet here.
 */
export function distributorsQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        distributor[distributor],
        _period,
        ${OWN_SALES}${itemFilters(filters, "        ")},
        "calculated", [Promotion Discount Calculated],
        "paid", [Promotion Discount Paid],
        "variance", [Variance Promotion Discount Paid/Calculated],
        "index", [Index Promotion Discount Paid/Calculated]
    ),
    NOT ISBLANK([calculated]) || NOT ISBLANK([paid])
)
ORDER BY ABS([variance]) DESC, distributor[distributor]`;
}

export interface Distributor {
    distributor: string | null;
    calculated: number | null;
    paid: number | null;
    variance: number | null;
    index: number | null;
}

/** What a row of the table is: a retailer or a product. */
export type RowKind = "retailer" | "item";

const ROW_COLUMN: Record<RowKind, string> = { retailer: "retailer[name]", item: "'item'[description]" };

/**
 * One row per retailer or per product with promoted sell-out in the period: the sell-out, the calculated discount and its
 * rate, and for a retailer its share of the calculated discount. The largest discount first. A credit note pays the
 * distributor, so the paid discount has no row here.
 */
export function rowsQuery(kind: RowKind, period: Period, filters: Filters): string {
    const share = kind === "retailer" ? `,\n            "@share", [Promotion Discount Calculated Share]` : "";
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${ROW_COLUMN[kind]},
            _period,
            ${OWN_SALES}${itemFilters(filters, "            ")},
            "@sales", [Promotion Sales],
            "@calculated", [Promotion Discount Calculated],
            "@rate", [Promotion Discount Calculated Rate]${share}
        ),
        NOT ISBLANK([@sales]) || NOT ISBLANK([@calculated])
    ),
    "name", ${ROW_COLUMN[kind]},
    "sales", [@sales],
    "calculated", [@calculated],
    "rate", [@rate],
    "share", ${kind === "retailer" ? "[@share]" : "BLANK()"}
)
ORDER BY [calculated] DESC, [name]`;
}

export interface Row {
    name: string | null;
    sales: number | null;
    calculated: number | null;
    rate: number | null;
    /** The retailer's share of the calculated discount; blank for a product. */
    share: number | null;
}

/**
 * The steps of the promotions that run on a day of the period: the product, the first and the last day, the quantity a
 * retailer buys and the discount it then earns. A promotion joins the calendar by its first day, so the period is read
 * from both ends of the promotion, not as a date filter.
 */
export function stepsQuery(period: Period, filters: Filters): string {
    return `EVALUATE
CALCULATETABLE(
    SELECTCOLUMNS(
        FILTER(promotion, promotion[start_date] <= ${daxDate(period.to)} && promotion[end_date] >= ${daxDate(period.from)}),
        "item", RELATED('item'[description]),
        "start_date", promotion[start_date],
        "end_date", promotion[end_date],
        "quantity_step", promotion[quantity_step],
        "discount", promotion[discount]
    )${itemFilters(filters)}
)
ORDER BY [item], [start_date], [quantity_step]`;
}

export interface Step {
    item: string | null;
    start_date: unknown;
    end_date: unknown;
    quantity_step: number | null;
    discount: number | null;
}
