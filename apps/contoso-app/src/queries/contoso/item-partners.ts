import { daxFilters, daxText, FILTER_COLUMNS, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/** What the side panel of Contoso → Items shows the partners of: a product family, an item, or all. */
export type Selection = { kind: "family" | "item"; name: string } | null;

/**
 * The partners of the chosen family or item of Contoso → Items in the period, or of every
 * item when none is chosen, the largest first: the customer type and the city, the sales, the same
 * days last year and the plan to date with the change against each, in value and in quantity (the
 * quantity of last year and of the plan as in `items-table.ts`). A partner that bought in the same days last year but not in the period shows too,
 * with its sales blank, for the page to list apart. The data set is fixed to Contoso
 * (`data_set_order` 1), and the filters of the page apply (`filters.ts`).
 */
export function query(period: Period, selection: Selection, filters: Filters): string {
    const chosen = selection ? `,\n        TREATAS({ ${daxText(selection.name)} }, ${FILTER_COLUMNS[selection.kind]})` : "";
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        customer[customer_type],
        customer[city],
        customer[name],
        _period,
        TREATAS({ 1 }, data_set[data_set_order])${chosen}${daxFilters(filters, undefined, "        ")},
        "sales", [Sales Value Actual Year],
        "prior", [Sales Value Prior Year YTD],
        "plan", [Sales Plan YTD],
        "prior_index", [Index Sales Value Actual/Prior YTD],
        "plan_index", [Index Sales Value Actual/Plan YTD],
        "packs", [Sales Quantity Actual Year],
        "packs_prior", [Sales Quantity Prior Year YTD],
        "packs_plan", [Sales Plan Quantity YTD],
        "packs_prior_index", [Index Sales Quantity Actual/Prior YTD],
        "packs_plan_index", IndexDif([Sales Quantity Actual Year], [Sales Plan Quantity YTD])
    ),
    NOT ISBLANK([sales]) || NOT ISBLANK([prior])
)
ORDER BY [sales] DESC, [prior] DESC`;
}

export interface ItemPartner {
    customer_type: string | null;
    city: string | null;
    name: string | null;
    /** Blank for a partner that bought in the same days last year only. */
    sales: number | null;
    prior: number | null;
    plan: number | null;
    prior_index: number | null;
    plan_index: number | null;
    packs: number | null;
    packs_prior: number | null;
    packs_plan: number | null;
    packs_prior_index: number | null;
    packs_plan_index: number | null;
}
