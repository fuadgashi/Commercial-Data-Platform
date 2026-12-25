import type { Filters } from "../contoso/filters";
import { dataSet, itemFilters, ROW_COLUMN, type DataSet, type RowKind } from "./overview";

/**
 * Plan → Where the plan falls short: where the year stands behind or ahead of its plan, by distributor, by product family or by
 * product, as the report's `Plan` page sets the plan by customer and by family (docs/business-rules.md, Plan). The same data set and
 * filters as `overview.ts`, the whole year with no period. Every figure is a measure of the model.
 */
export type { RowKind };

/**
 * One row per distributor, family or product with a plan or a sale this year: the sales and the plan to today, the
 * difference and the change, the plan of the year and what remains of it, and last year's same days with the change
 * against them. The largest shortfall first.
 */
export function rowsQuery(kind: RowKind, set: DataSet, filters: Filters): string {
    return `EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${ROW_COLUMN[kind]},
            ${dataSet(set)}${itemFilters(filters, "            ")},
            "@actual", [Sales Value Actual Year],
            "@plan_to_date", [Sales Plan YTD],
            "@variance", [Variance Sales Value Actual/Plan YTD],
            "@index", [Index Sales Value Actual/Plan YTD],
            "@plan", [Sales Plan],
            "@remaining", [Plan Remaining],
            "@prior", [Sales Value Prior Year YTD],
            "@growth", [Index Sales Value Actual/Prior YTD]
        ),
        NOT ISBLANK([@plan]) || NOT ISBLANK([@actual])
    ),
    "name", ${ROW_COLUMN[kind]},
    "actual", [@actual],
    "plan_to_date", [@plan_to_date],
    "variance", [@variance],
    "index", [@index],
    "plan", [@plan],
    "remaining", [@remaining],
    "prior", [@prior],
    "growth", [@growth]
)
ORDER BY [variance] ASC, [name]`;
}

export interface Row {
    name: string | null;
    actual: number | null;
    plan_to_date: number | null;
    variance: number | null;
    index: number | null;
    plan: number | null;
    remaining: number | null;
    prior: number | null;
    growth: number | null;
}
