import { daxFilters, type Filters } from "../contoso/filters";

/**
 * Models → The portfolio: the BCG matrix by product, as the report's `BCG Product` page counts it
 * (docs/business-rules.md, Groups and matrix). Contoso's own sales (data set 1), this year to date against
 * the same days last year, with no period. The filters of Contoso apply. Every share, growth and quadrant is a measure of
 * the model; the queries only group by the model's quadrants.
 */
const OWN = "TREATAS({ 1 }, data_set[data_set_order])";

/**
 * The four quadrants in the model's order and words, each with its products, their sales this year and last year, and its
 * part of the sales on the matrix. Grouping by `bcg_quadrant` makes `BCG Product Quadrant` keep only the quadrant's products.
 */
export function quadrantsQuery(filters: Filters): string {
    return `DEFINE
    MEASURE 'measure'[Quadrant Sales] = SUMX(FILTER(VALUES('item'[item_no]), NOT ISBLANK([BCG Product Quadrant])), [BCG Sales Actual Year])
EVALUATE
SUMMARIZECOLUMNS(
    bcg_quadrant[sort],
    bcg_quadrant[quadrant],
    ${OWN}${daxFilters(filters)},
    "products", COUNTROWS(FILTER(VALUES('item'[item_no]), NOT ISBLANK([BCG Product Quadrant]))) + 0,
    "sales", [Quadrant Sales],
    "prior", SUMX(FILTER(VALUES('item'[item_no]), NOT ISBLANK([BCG Product Quadrant])), [BCG Sales Prior Year YTD]),
    "share", DIVIDE([Quadrant Sales], CALCULATE([Quadrant Sales], REMOVEFILTERS(bcg_quadrant)))
)
ORDER BY bcg_quadrant[sort]`;
}

export interface Quadrant {
    sort: 1 | 2 | 3 | 4;
    quadrant: string;
    products: number;
    sales: number | null;
    prior: number | null;
    share: number | null;
}

/** The ends of the matrix's axes, from the model: the share axis in whole decades around 1, the growth axis from -100% to +300%. */
export function axesQuery(filters: Filters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "share_min", [BCG Product Share Axis Min],
        "share_max", [BCG Product Share Axis Max],
        "growth_min", [BCG Product Growth Axis Min],
        "growth_max", [BCG Product Growth Axis Max]
    ),
    ${OWN}${daxFilters(filters)}
)`;
}

export interface Axes {
    share_min: number;
    share_max: number;
    growth_min: number;
    growth_max: number;
}

/**
 * One row for each product on the matrix: its product family, its quadrant, its relative share, its growth and the
 * growth drawn on the axis, and its sales this year and last year, the largest sales first.
 */
export function productsQuery(filters: Filters): string {
    return `EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            'item'[item_no],
            'item'[description],
            'item'[product_family],
            ${OWN}${daxFilters(filters, undefined, "            ")},
            "@quadrant", [BCG Product Quadrant],
            "@share", [BCG Product Relative Share],
            "@growth", [BCG Product Growth],
            "@growth_axis", [BCG Product Growth Axis],
            "@sales", [BCG Sales Actual Year],
            "@prior", [BCG Sales Prior Year YTD]
        ),
        NOT ISBLANK([@quadrant])
    ),
    "item_no", 'item'[item_no],
    "name", 'item'[description],
    "family", 'item'[product_family],
    "quadrant", [@quadrant],
    "share", [@share],
    "growth", [@growth],
    "growth_axis", [@growth_axis],
    "sales", [@sales],
    "prior", [@prior]
)
ORDER BY [sales] DESC, [name]`;
}

export interface Product {
    item_no: string;
    name: string | null;
    family: string | null;
    quadrant: 1 | 2 | 3 | 4;
    share: number | null;
    growth: number | null;
    growth_axis: number | null;
    sales: number | null;
    prior: number | null;
}
