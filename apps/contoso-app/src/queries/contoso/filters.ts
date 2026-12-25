/**
 * The filters of Contoso → Sales: any number of groups, product families, items and partners;
 * none chosen means all. The chosen values become a filter argument of every query of the page, a
 * `TREATAS` of the values on their column, so every measure reads only the rows of those values. The
 * group is the product group of the sales agents (`item[agent_group]`), the product family the
 * product family of the item (`item[product_family]`), the item its description and the partner the
 * customer's name.
 */
export interface Filters {
    group: readonly string[];
    family: readonly string[];
    item: readonly string[];
    partner: readonly string[];
}

export type FilterKey = keyof Filters;

export const NO_FILTERS: Filters = { group: [], family: [], item: [], partner: [] };

export const FILTER_COLUMNS: Record<FilterKey, string> = {
    group: "'item'[agent_group]",
    family: "'item'[product_family]",
    item: "'item'[description]",
    partner: "customer[name]",
};

/** The filters on the items: the payments are booked by customer, not by item, so these leave them as they are. */
export const ITEM_FILTERS: FilterKey[] = ["group", "family", "item"];

/** A value as a DAX text: the value in double quotes, a double quote inside it doubled. */
export function daxText(value: string): string {
    return `"${value.replace(/"/g, '""')}"`;
}

/**
 * The chosen filters as filter arguments, each led by a comma and a new line, to follow the last
 * filter argument of a `CALCULATETABLE` or a `SUMMARIZECOLUMNS`. `only` keeps the filters named,
 * for the choices of the filters themselves; an empty string when nothing is chosen.
 */
export function daxFilters(filters: Filters, only: FilterKey[] = Object.keys(FILTER_COLUMNS) as FilterKey[], indent = "    "): string {
    return only
        .filter((key) => filters[key].length > 0)
        .map((key) => `,\n${indent}TREATAS({ ${filters[key].map(daxText).join(", ")} }, ${FILTER_COLUMNS[key]})`)
        .join("");
}

/** True when a filter on the items is chosen. */
export function filtersItems(filters: Filters): boolean {
    return ITEM_FILTERS.some((key) => filters[key].length > 0);
}
