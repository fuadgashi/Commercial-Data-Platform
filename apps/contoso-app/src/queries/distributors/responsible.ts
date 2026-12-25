import { daxText, type Filters } from "../contoso/filters";
import { daxPeriod, type Period } from "../contoso/period";
import { FIGURES, itemFilters, rowMeasures, SELL_OUT, weeksOf, type Unit } from "./overview";

/**
 * Distributors → Responsible: the distributors' sales to the retailers by the sales agent or by the field
 * representative of the place. The two are never added together: an agent holds every product sold in the places of the
 * route, a representative only the products and the places of the representatives.
 */
export type Team = "agent" | "fieldrep";

const COLUMNS: Record<Team, { person: string; place: string; id: string; group: string }> = {
    agent: { person: "place[agent]", place: "place[place]", id: "place[place_id]", group: "'item'[agent_group]" },
    fieldrep: { person: "fieldrep_place[fieldrep]", place: "fieldrep_place[place]", id: "fieldrep_place[place_id]", group: "'item'[fieldrep_group]" },
};

/** Only the rows that have an agent or a representative. */
const withPerson = (team: Team) => `,\n    FILTER(ALL(${COLUMNS[team].person}), NOT ISBLANK(${COLUMNS[team].person}))`;
/** The chosen person as a filter argument; with none chosen every representative, or the whole sell-out for the agents. */
const ofPerson = (team: Team, person: string | null) =>
    person !== null ? `,\n    TREATAS({ ${daxText(person)} }, ${COLUMNS[team].person})` : team === "fieldrep" ? withPerson(team) : "";
/**
 * The filters of the page: the filters of the items, the product group of the team and the product (`item_no`) chosen
 * on By product group, and the unit of the sales, in value or in packs.
 */
export type PageFilters = Filters & { teamGroup?: string | null; teamItem?: string | null; unit?: Unit };
/** The measures of the sales in the unit of the page. */
const figures = (filters: PageFilters) => FIGURES[filters.unit ?? "value"];
/** The chosen product group of the team and the chosen product as filter arguments; nothing when none is chosen. */
const ofGroup = (team: Team, filters: PageFilters, indent = "    ") =>
    `${filters.teamGroup ? `,\n${indent}TREATAS({ ${daxText(filters.teamGroup)} }, ${COLUMNS[team].group})` : ""}${filters.teamItem ? `,\n${indent}TREATAS({ ${daxText(filters.teamItem)} }, 'item'[item_no])` : ""}`;
/** The filters of the items and the chosen product group as filter arguments. */
const pageFilters = (team: Team, filters: PageFilters, indent?: string) => `${itemFilters(filters, indent)}${ofGroup(team, filters, indent)}`;
const ofPlace = (team: Team, place: string) => `,\n    TREATAS({ ${daxText(place)} }, ${COLUMNS[team].place})${team === "fieldrep" ? withPerson(team) : ""}`;

/**
 * One row per agent or representative and one row of the total (`is_total`). The agents' total is the whole sell-out, so
 * the sales without a place stand in a row without a name; the representatives' total holds their products and places only.
 */
export function peopleQuery(team: Team, period: Period, filters: PageFilters): string {
    const { person } = COLUMNS[team];
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    ROLLUPADDISSUBTOTAL(${person}, "is_total"),
    _period,
    ${SELL_OUT}${ofPerson(team, null)}${pageFilters(team, filters)},
    ${rowMeasures(filters.unit)}
)
ORDER BY [is_total], [sales] DESC`;
}

/** The weeks of this year, whatever the period, of every agent or representative or of the chosen one. */
export function weeksQuery(team: Team, filters: PageFilters, person: string | null): string {
    return weeksOf(filters, `${ofPerson(team, person)}${ofGroup(team, filters)}`, filters.unit);
}

/**
 * Every place with an agent or a representative, also one without sales, as the map colours each by its person; with the
 * retailers that bought in the period and none in the same days last year, and the reverse; the products sold against
 * the same days last year; and every retailer that bought in the place anywhere in the data, whatever the period and the
 * products chosen, and the share of them that bought in the period.
 */
export function placesQuery(team: Team, period: Period, filters: PageFilters): string {
    const { person, place, id } = COLUMNS[team];
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    ${place},
    ${person},
    _period,
    ${SELL_OUT}${withPerson(team)}${pageFilters(team, filters)},
    ${rowMeasures(filters.unit)},
    "prior_gap", ${figures(filters).prior_gap},
    "plan_gap", ${figures(filters).plan_gap},
    "retailers_new", [Numeric Distribution New Actual Year],
    "retailers_lost", [Numeric Distribution Lost Actual Year],
    "products_prior", [Products Count Prior Year YTD],
    "products_index", [Index Products Count Actual/Prior YTD],
    "retailers_total", [Retailers Known],
    "coverage", [Coverage Actual Year],
    "id", MIN(${id})
)
ORDER BY [sales] DESC, ${place}`;
}

export interface PlaceSales {
    place: string;
    agent?: string;
    fieldrep?: string;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    prior_gap: number | null;
    plan: number | null;
    plan_index: number | null;
    plan_gap: number | null;
    products: number | null;
    retailers: number | null;
    retailers_prior: number | null;
    retailers_index: number | null;
    /** The retailers that bought in the period and not in the same days last year. */
    retailers_new: number | null;
    /** The retailers that bought in the same days last year and not in the period. */
    retailers_lost: number | null;
    products_prior: number | null;
    products_index: number | null;
    /** Every retailer that bought in the place anywhere in the data, whatever the period and the products chosen. */
    retailers_total: number | null;
    /** The share of retailers_total that bought in the period. */
    coverage: number | null;
}

/**
 * The sales by product group of the team, the agents' group (`item[agent_group]`) or the representatives'
 * (`item[fieldrep_group]`), against the plan and the same days last year, of every person or of the chosen one.
 */
export function groupsQuery(team: Team, period: Period, filters: PageFilters, person: string | null): string {
    const f = figures(filters);
    const { group } = COLUMNS[team];
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        ${group},
        _period,
        ${SELL_OUT}${ofPerson(team, person).replace(/\n/g, "\n    ")}${itemFilters(filters, "        ")},
        "sales", ${f.sales},
        "prior", ${f.prior},
        "prior_index", ${f.prior_index},
        "plan", ${f.plan},
        "plan_index", ${f.plan_index},
        "products", [Products Count Actual Year]
    ),
    NOT ISBLANK(${group})
)
ORDER BY [sales] DESC, ${group}`;
}

/** The products of one product group of the team, of every person or of the chosen one, the largest first; a product with a plan and no sale too. */
export function groupProductsQuery(team: Team, period: Period, filters: PageFilters, person: string | null, group: string): string {
    const f = figures(filters);
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    'item'[item_no],
    'item'[description],
    _period,
    ${SELL_OUT}${ofPerson(team, person)},
    TREATAS({ ${daxText(group)} }, ${COLUMNS[team].group})${itemFilters(filters)},
    "sales", ${f.sales},
    "prior", ${f.prior},
    "prior_index", ${f.prior_index},
    "plan", ${f.plan},
    "plan_index", ${f.plan_index}
)
ORDER BY [sales] DESC, 'item'[description], 'item'[item_no]`;
}

export interface GroupProduct {
    item_no: string;
    description: string | null;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    plan: number | null;
    plan_index: number | null;
}

export interface GroupSales {
    agent_group?: string;
    fieldrep_group?: string;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    plan: number | null;
    plan_index: number | null;
    products: number | null;
}

/**
 * The reach of each product in a place: the retailers that bought it and their share of the retailers that bought any
 * product there (`Numeric Distribution Share Actual Year`), and its sales there, the weakest first. A product with a plan in the place and no
 * sale stands with no retailer.
 */
export function placeReachQuery(team: Team, place: string, period: Period, filters: PageFilters): string {
    const f = figures(filters);
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SUMMARIZECOLUMNS(
    'item'[item_no],
    'item'[description],
    _period,
    ${SELL_OUT}${ofPlace(team, place)}${pageFilters(team, filters)},
    "retailers", [Numeric Distribution Actual Year],
    "reach", [Numeric Distribution Share Actual Year],
    "sales", ${f.sales},
    "prior", ${f.prior},
    "prior_index", ${f.prior_index},
    "plan", ${f.plan}
)
ORDER BY [reach] DESC, 'item'[description], 'item'[item_no]`;
}

export interface ProductReach {
    item_no: string;
    description: string | null;
    retailers: number | null;
    /** The share of the retailers of the place that bought the product. */
    reach: number | null;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    plan: number | null;
}

/** The agent and the representative of a place. */
export function peopleOfPlaceQuery(place: string): string {
    const of = (team: Team) => `CALCULATE(MAX(${COLUMNS[team].person}), TREATAS({ ${daxText(place)} }, ${COLUMNS[team].place}))`;
    return `EVALUATE ROW("agent", ${of("agent")}, "fieldrep", ${of("fieldrep")})`;
}

export type PeopleOfPlace = Record<Team, string | null>;

/**
 * The retailers of a place, the largest first, by the key of the sell-out, with the products each bought; the sales that
 * name no retailer stand in one row without a key.
 */
export function placeRetailersQuery(team: Team, place: string, period: Period, filters: PageFilters): string {
    const f = figures(filters);
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
    VAR _place_products = CALCULATE([Products Count Actual Year], _period, ${SELL_OUT}${ofPlace(team, place)}${pageFilters(team, filters)})
EVALUATE
SUMMARIZECOLUMNS(
    sell_out[outlet_key],
    retailer[name],
    _period,
    ${SELL_OUT}${ofPlace(team, place)}${pageFilters(team, filters)},
    "sales", ${f.sales},
    "prior", ${f.prior},
    "prior_index", ${f.prior_index},
    "products", [Products Count Actual Year],
    "products_place", IF(NOT ISBLANK([Sales Value Actual Year]) || NOT ISBLANK([Sales Value Prior Year YTD]), _place_products),
    "product_share", DIVIDE([Products Count Actual Year], _place_products)
)
ORDER BY [product_share] DESC, [sales] DESC, sell_out[outlet_key]`;
}

export interface PlaceRetailer {
    /** The tax number: the key of the row, never shown. */
    outlet_key: string | null;
    name: string | null;
    sales: number | null;
    prior: number | null;
    prior_index: number | null;
    /** The products the retailer bought in the period. */
    products: number | null;
    /** The products that any retailer of the place bought in the period. */
    products_place: number | null;
    /** The share of the products sold in the place that the retailer bought. */
    product_share: number | null;
}
