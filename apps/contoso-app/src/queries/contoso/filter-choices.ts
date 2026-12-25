import { daxFilters, type Filters } from "./filters";
import { daxPeriod, type Period } from "./period";

/**
 * The choices of the filters of Contoso → Sales for the period, so a list offers only what sold
 * in it. `itemsQuery` gives each item with Contoso sales, with its group and its product family,
 * under the partners chosen; the page narrows the three lists of the items by the other two from
 * these rows. `partnersQuery` gives each partner with sales under the filters on the items, with
 * its customer type and its city, for the drill-down from the type to the city to the partner. The
 * data set is fixed to Contoso (`data_set_order` 1); with `sellOut` the items are those the
 * distributors sold (`data_set_order` 2), whatever the partner.
 */
export function itemsQuery(period: Period, filters: Filters, sellOut = false): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    'item'[agent_group],
    'item'[product_family],
    'item'[description],
    _period,
    TREATAS({ ${sellOut ? 2 : 1} }, data_set[data_set_order])${sellOut ? "" : daxFilters(filters, ["partner"])},
    "sales", [Sales Value Actual Year]
)
ORDER BY 'item'[description]`;
}

export function partnersQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    customer[customer_type],
    customer[city],
    customer[name],
    _period,
    TREATAS({ 1 }, data_set[data_set_order])${daxFilters(filters, ["group", "family", "item"])},
    "sales", [Sales Value Actual Year]
)
ORDER BY customer[customer_type], customer[city], customer[name]`;
}

export interface ItemChoice {
    agent_group: string | null;
    product_family: string | null;
    description: string | null;
    sales: number | null;
}

export interface PartnerChoice {
    /** The customer's posting group in Business Central, such as DOMESTIC; empty when it has none. */
    customer_type: string | null;
    city: string | null;
    name: string | null;
    sales: number | null;
}
