import { daxFilters, daxText, ITEM_FILTERS, type Filters } from "../contoso/filters";

/**
 * Plan → Overview: will the year's plan be reached, as the report's `Plan` page and its tooltip `TT-Plan-Stat` count
 * it (docs/business-rules.md, Plan). The plan is the distributors' plan, and the same lines stand as the plan of Contoso's own sales, so
 * every query reads one data set, Contoso's own sales (1) or the sell-out (2), and the filters on the items. The plan
 * holds this year only, so the queries read the whole year, with no period: the `… Actual Year` measures count this year
 * to today. Every figure and every change is a measure or a function of the model.
 */
export type DataSet = 1 | 2;

export const dataSet = (set: DataSet) => `TREATAS({ ${set} }, data_set[data_set_order])`;

export const itemFilters = (filters: Filters, indent = "    ") => daxFilters(filters, ITEM_FILTERS, indent);

/** The rows of Where the plan falls short: by distributor, by product family or by product. */
export type RowKind = "distributor" | "family" | "item";

export const ROW_COLUMN: Record<RowKind, string> = { distributor: "distributor[distributor]", family: "'item'[product_family]", item: "'item'[description]" };

/** One row of Where the plan falls short; a blank name is the row without a value, such as Contoso's customers that are not distributors. */
export interface RowScope {
    kind: RowKind;
    name: string | null;
}

/** The year against the plan: the plan of the year and to date, the sales, the projected year-end, what remains, the pace and the need per working day, last year, and the products under their plan. */
export function figuresQuery(set: DataSet, filters: Filters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "plan", [Plan Target],
        "plan_to_date", [Plan Target To Date],
        "actual", [Plan Actual Sales],
        "variance", [Plan Variance],
        "index", [Plan Index],
        "projected", [Plan Sales Trend],
        "projected_index", [Plan Trend Index],
        "remaining", [Plan Remaining],
        "daily_need", [Plan Daily Need],
        "daily_pace", [Plan Daily Pace],
        "days_left", [Plan Working Days Remaining],
        "prior", [Plan Prior Year Sales],
        "growth", [Plan Growth Actual/Prior],
        "products_plan", [Products with Plan Actual Year],
        "products_under", [Products Under Plan Actual Year]
    ),
    ${dataSet(set)}${itemFilters(filters)}
)`;
}

export interface Figures {
    plan: number | null;
    plan_to_date: number | null;
    actual: number | null;
    variance: number | null;
    index: number | null;
    projected: number | null;
    projected_index: number | null;
    remaining: number | null;
    daily_need: number | null;
    daily_pace: number | null;
    days_left: number | null;
    prior: number | null;
    growth: number | null;
    products_plan: number | null;
    products_under: number | null;
}

/**
 * The 12 months of this year: the sales, the plan of the whole month, the plan to today with the change of the sales
 * against it, and the whole month last year. A month to come holds the plan alone. With `row`, one row of Where the plan falls short.
 */
export function monthsQuery(set: DataSet, filters: Filters, row: RowScope | null = null): string {
    const ofRow = row === null ? "" : `,\n    TREATAS({ ${row.name === null ? "BLANK()" : daxText(row.name)} }, ${ROW_COLUMN[row.kind]})`;
    return `DEFINE
    VAR _this_year = FILTER(ALL('date'[date]), YEAR('date'[date]) = YEAR(TODAY()))
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _this_year,
    ${dataSet(set)}${itemFilters(filters)}${ofRow},
    "actual", [Sales Value],
    "plan", [Sales Plan],
    "plan_to_date", [Sales Plan YTD],
    "index", IndexDif([Sales Value], [Sales Plan YTD]),
    "prior", PrevYear([Sales Value])
)
ORDER BY 'date'[year_month_key]`;
}

export interface Month {
    year_month_key: number;
    actual: number | null;
    plan: number | null;
    plan_to_date: number | null;
    index: number | null;
    prior: number | null;
}
