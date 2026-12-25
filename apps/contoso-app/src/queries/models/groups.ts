import { daxFilters, ITEM_FILTERS, type Filters } from "../contoso/filters";

/**
 * Models → Groups: the four groups of the products and of the retailers, by k-means on the last twelve months of the
 * sell-out, as the report's `Product Groups` and `Client Groups` pages count them (docs/business-rules.md, Groups and matrix).
 * The sell-out (data set 2) and the filters on the items. A product's presence is the retailers it reaches; a retailer's
 * presence is the products it buys. Every figure is a measure of the model; the groups are its columns.
 */
export type GroupKind = "item" | "retailer";

const SELL_OUT = "TREATAS({ 2 }, data_set[data_set_order])";

const GROUP_COLUMN: Record<GroupKind, string> = { item: "'item'[cluster]", retailer: "retailer[cluster]" };

const NAME_COLUMN: Record<GroupKind, string> = { item: "'item'[description]", retailer: "retailer[name]" };

/** What a group counts: the products in it reach retailers, the retailers in it buy products. */
const PRESENCE: Record<GroupKind, string> = { item: "[Numeric Distribution Twelve Months]", retailer: "[Products Count Twelve Months]" };

/** How many a group holds: the products of a product group, the retailers of a retailer group. */
const MEMBERS: Record<GroupKind, string> = { item: "[Products Count Twelve Months]", retailer: "[Numeric Distribution Twelve Months]" };

const filtersOf = (filters: Filters, indent: string) => daxFilters(filters, ITEM_FILTERS, indent);

/**
 * The four groups: how many each holds, its sales of the twelve months and their part of the whole, and its presence with
 * its part of the whole: the retailers reached for the products, the products bought for the retailers.
 */
export function groupsQuery(kind: GroupKind, filters: Filters): string {
    const group = GROUP_COLUMN[kind];
    return `DEFINE
    VAR _sales = CALCULATE([Sales Value Twelve Months], ${SELL_OUT}${filtersOf(filters, "        ")})
    VAR _presence = CALCULATE(${PRESENCE[kind]}, ${SELL_OUT}${filtersOf(filters, "        ")})
EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${group},
            ${SELL_OUT}${filtersOf(filters, "            ")},
            "@members", ${MEMBERS[kind]},
            "@sales", [Sales Value Twelve Months],
            "@presence", ${PRESENCE[kind]}
        ),
        NOT ISBLANK(${group})
    ),
    "group", ${group},
    "members", [@members],
    "sales", [@sales],
    "sales_share", DIVIDE([@sales], _sales),
    "presence", [@presence],
    "presence_share", DIVIDE([@presence], _presence)
)
ORDER BY [group]`;
}

export interface Group {
    group: string;
    members: number | null;
    sales: number | null;
    sales_share: number | null;
    presence: number | null;
    presence_share: number | null;
}

/** Each group's sell-out by week over the last twelve months. */
export function weeksQuery(kind: GroupKind, filters: Filters): string {
    const group = GROUP_COLUMN[kind];
    return `EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        'date'[week_start],
        ${group},
        ${SELL_OUT}${filtersOf(filters, "        ")},
        DATESBETWEEN('date'[date], EOMONTH(TODAY(), -13) + 1, EOMONTH(TODAY(), -1)),
        "sales", [Sales Value]
    ),
    NOT ISBLANK(${group})
)
ORDER BY 'date'[week_start], ${group}`;
}

export interface Week {
    week_start: unknown;
    cluster: string;
    sales: number | null;
}

/**
 * One row for each product or retailer with a group, the largest first: its group, its sales of the twelve months and
 * their part of the whole, its presence and its part of the whole, its growth this year to date against the same days last
 * year, and the date of its last sale with the days since.
 */
export function membersQuery(kind: GroupKind, filters: Filters): string {
    const group = GROUP_COLUMN[kind];
    const name = NAME_COLUMN[kind];
    const keys = kind === "item" ? "'item'[item_no],\n            'item'[description],\n            'item'[product_family]" : "retailer[tax_no],\n            retailer[name]";
    const extra = kind === "item" ? `,\n    "detail", 'item'[product_family]` : `,\n    "detail", BLANK()`;
    return `DEFINE
    VAR _sales = CALCULATE([Sales Value Twelve Months], ${SELL_OUT}${filtersOf(filters, "        ")})
    VAR _presence = CALCULATE(${PRESENCE[kind]}, ${SELL_OUT}${filtersOf(filters, "        ")})
EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${keys},
            ${group},
            ${SELL_OUT}${filtersOf(filters, "            ")},
            "@sales", [Sales Value Twelve Months],
            "@presence", ${PRESENCE[kind]},
            "@growth", [Index Sales Value Actual/Prior YTD],
            "@last", [Last Sale Date],
            "@days", [Days Since Last Sale]
        ),
        NOT ISBLANK(${group}) && NOT ISBLANK([@sales])
    ),
    "name", ${name},
    "group", ${group}${extra},
    "sales", [@sales],
    "sales_share", DIVIDE([@sales], _sales),
    "presence", [@presence],
    "presence_share", DIVIDE([@presence], _presence),
    "growth", [@growth],
    "last_sale", [@last],
    "days", [@days]
)
ORDER BY [sales] DESC, [name]`;
}

export interface Member {
    name: string | null;
    group: string;
    detail: string | null;
    sales: number | null;
    sales_share: number | null;
    presence: number | null;
    presence_share: number | null;
    growth: number | null;
    last_sale: unknown;
    days: number | null;
}
