import { daxFilters, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * The values of each row of Contoso → Items, for an item, a product family, a partner of an
 * item and the total: the sales, the same days last year and the plan to date with the change
 * against each, in value and in quantity, and the plan of the whole year, which orders the rows
 * without sales. The plan of the whole year reads with this year as the date filter. The quantity
 * of the same days last year is `Sales Quantity Prior Year YTD` with its change
 * `Index Sales Quantity Actual/Prior YTD`, and the plan in quantity to date
 * `Sales Plan Quantity YTD` with its change by the model's `IndexDif`.
 */
export function itemMeasures(indent: string): string {
    return [
        `"sales", [Sales Value Actual Year]`,
        `"prior", [Sales Value Prior Year YTD]`,
        `"plan", [Sales Plan YTD]`,
        `"prior_index", [Index Sales Value Actual/Prior YTD]`,
        `"plan_index", [Index Sales Value Actual/Plan YTD]`,
        `"plan_year", CALCULATE([Sales Plan], _this_year)`,
        `"packs", [Sales Quantity Actual Year]`,
        `"packs_prior", [Sales Quantity Prior Year YTD]`,
        `"packs_prior_index", [Index Sales Quantity Actual/Prior YTD]`,
        `"packs_plan", [Sales Plan Quantity YTD]`,
        `"packs_plan_index", IndexDif([Sales Quantity Actual Year], [Sales Plan Quantity YTD])`,
    ].map((line) => indent + line).join(",\n");
}

export const THIS_YEAR = "VAR _this_year = DATESBETWEEN('date'[date], DATE(YEAR(TODAY()), 1, 1), DATE(YEAR(TODAY()), 12, 31))";

/**
 * The product families and their items for the period, with a subtotal for each family
 * (`is_item` 1 on its row) and the total (`is_family` 1): an item with sales this year or a plan
 * shows, even without sales in the period. The page sorts the rows. The data set is fixed to
 * Contoso (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function query(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    ${THIS_YEAR}
EVALUATE
SUMMARIZECOLUMNS(
    ROLLUPADDISSUBTOTAL('item'[product_family], "is_family", 'item'[description], "is_item"),
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters)},
${itemMeasures("    ")}
)`;
}

/** The values of a row: an item, a family, a partner or the total. */
export interface ItemValues {
    sales: number | null;
    prior: number | null;
    plan: number | null;
    prior_index: number | null;
    plan_index: number | null;
    plan_year: number | null;
    packs: number | null;
    packs_prior: number | null;
    packs_prior_index: number | null;
    packs_plan: number | null;
    packs_plan_index: number | null;
}

export interface ItemRow extends ItemValues {
    product_family: string | null;
    description: string | null;
    /** True on the total of all families. */
    is_family: boolean | null;
    /** True on the subtotal of a family and on the total. */
    is_item: boolean | null;
}
