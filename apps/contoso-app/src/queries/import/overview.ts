import { daxMarket, type MarketFilters } from "./filters";

/**
 * Import → Market: what the market imports in the latest customs year against the year before, as the report's `Market`
 * page counts it (docs/business-rules.md, Import market). Every query reads the filters of Import; every figure and every change is a measure
 * of the model.
 */

/** The import value, packs, value per pack and importers of the two customs years, each with its change. */
export function figuresQuery(filters: MarketFilters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "value", [Import Value Latest Year],
        "value_prior", [Import Value Prior Year],
        "value_index", [Index Import Value Latest/Prior],
        "value_variance", [Variance Import Value Latest/Prior],
        "packs", [Import Packs Latest Year],
        "packs_prior", [Import Packs Prior Year],
        "packs_index", [Index Import Packs Latest/Prior],
        "price", [Import Price Latest Year],
        "price_prior", [Import Price Prior Year],
        "price_index", [Index Import Price Latest/Prior],
        "importers", [Importers Count Latest Year],
        "importers_prior", [Importers Count Prior Year],
        "manufacturers", [Manufacturers Count Latest Year],
        "bridge_packs", [Import Bridge Packs],
        "bridge_price", [Import Bridge Price],
        "bridge_new", [Import Bridge New Products],
        "bridge_dropped", [Import Bridge Dropped Products]
    )${daxMarket(filters)}
)`;
}

export interface Figures {
    value: number | null;
    value_prior: number | null;
    value_index: number | null;
    value_variance: number | null;
    packs: number | null;
    packs_prior: number | null;
    packs_index: number | null;
    price: number | null;
    price_prior: number | null;
    price_index: number | null;
    importers: number | null;
    importers_prior: number | null;
    manufacturers: number | null;
    bridge_packs: number | null;
    bridge_price: number | null;
    bridge_new: number | null;
    bridge_dropped: number | null;
}

/** The ways to split the market: by class group, by form and by country of origin. */
export type SplitKind = "classGroup" | "form" | "country";

const SPLIT_COLUMN: Record<SplitKind, string> = { classGroup: "customs_import[class_group]", form: "customs_import[product_form]", country: "customs_import[origin_country]" };

/** One row for each class group, form or country imported in either year: the value of both years and the change, the largest value first. */
export function splitQuery(kind: SplitKind, filters: MarketFilters): string {
    return rowsOf(SPLIT_COLUMN[kind], filters, "[value] DESC");
}

/**
 * One row for each segment imported in either year: the value of both years, the change, the value per pack, and the
 * segment's leading importer with its share, the largest value first.
 */
export function segmentsQuery(filters: MarketFilters): string {
    return rowsOf("customs_import[primary_segment]", filters, "[value] DESC", [
        ["price", "[Import Price Latest Year]"],
        ["leader", "[Leading Importer Latest Year]"],
        ["leader_share", "[Leading Importer Share Latest Year]"],
    ]);
}

/** The products behind the change: the ten products whose import value changed most, up or down. */
export const PRODUCTS_LIMIT = 10;

export function productsQuery(filters: MarketFilters): string {
    return `EVALUATE
TOPN(
    ${PRODUCTS_LIMIT},
    ${selected("customs_import[product_name]", filters, [["size", "[Import Value Change Size]"]], "    ")},
    [size], DESC
)
ORDER BY [size] DESC`;
}

/** The rows of one column with the value of both years, the change and the extra columns, without the rows of neither year, the column as `name`. */
function selected(column: string, filters: MarketFilters, extra: [string, string][], indent: string): string {
    const extras = extra.map(([name, measure]) => `,\n${indent}            "${name}", ${measure}`).join("");
    const names = ["value", "value_prior", "variance", "index", ...extra.map(([name]) => name)];
    return `SELECTCOLUMNS(
${indent}    FILTER(
${indent}        SUMMARIZECOLUMNS(
${indent}            ${column}${daxMarket(filters, `${indent}            `)},
${indent}            "value", [Import Value Latest Year],
${indent}            "value_prior", [Import Value Prior Year],
${indent}            "variance", [Variance Import Value Latest/Prior],
${indent}            "index", [Index Import Value Latest/Prior]${extras}
${indent}        ),
${indent}        NOT ISBLANK([value]) || NOT ISBLANK([value_prior])
${indent}    ),
${indent}    "name", ${column},
${names.map((n) => `${indent}    "${n}", [${n}]`).join(",\n")}
${indent})`;
}

function rowsOf(column: string, filters: MarketFilters, order: string, extra: [string, string][] = []): string {
    return `EVALUATE
${selected(column, filters, extra, "")}
ORDER BY ${order}, [name]`;
}

export interface Split {
    name: string | null;
    value: number | null;
    value_prior: number | null;
    variance: number | null;
    index: number | null;
}

export interface Segment extends Split {
    price: number | null;
    leader: string | null;
    leader_share: number | null;
}

export interface Product extends Split {
    size: number | null;
}
