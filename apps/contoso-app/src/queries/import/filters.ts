import { daxText } from "../contoso/filters";

/**
 * The filters of Import, the slicers of the report's market pages: any number of segments, class groups, forms,
 * countries of origin and importers; none chosen means all. Each is a column of the customs records, and the chosen values
 * become a `TREATAS` on that column in every query of the section (docs/business-rules.md, Import market).
 */
export interface MarketFilters {
    segment: readonly string[];
    classGroup: readonly string[];
    form: readonly string[];
    country: readonly string[];
    importer: readonly string[];
}

export type MarketFilterKey = keyof MarketFilters;

export const NO_MARKET_FILTERS: MarketFilters = { segment: [], classGroup: [], form: [], country: [], importer: [] };

export const MARKET_COLUMNS: Record<MarketFilterKey, string> = {
    segment: "customs_import[primary_segment]",
    classGroup: "customs_import[class_group]",
    form: "customs_import[product_form]",
    country: "customs_import[origin_country]",
    importer: "customs_import[importer_name]",
};

export const MARKET_KEYS = Object.keys(MARKET_COLUMNS) as MarketFilterKey[];

/** The chosen filters as filter arguments, each led by a comma and a new line; `except` leaves one out, for its own choices. */
export function daxMarket(filters: MarketFilters, indent = "    ", except: MarketFilterKey | null = null): string {
    return MARKET_KEYS.filter((key) => key !== except && filters[key].length > 0)
        .map((key) => `,\n${indent}TREATAS({ ${filters[key].map(daxText).join(", ")} }, ${MARKET_COLUMNS[key]})`)
        .join("");
}

/** The latest customs year: every measure of the section reads it against the year before. */
export const yearQuery = `EVALUATE
ROW("year", CALCULATE(MAX(customs_import[year]), REMOVEFILTERS(customs_import)))`;

/** The values of one filter that the other chosen filters leave, as a slicer of the report offers them. */
export function choicesQuery(key: MarketFilterKey, filters: MarketFilters): string {
    return `EVALUATE
CALCULATETABLE(
    FILTER(VALUES(${MARKET_COLUMNS[key]}), NOT ISBLANK(${MARKET_COLUMNS[key]}))${daxMarket(filters, "    ", key)}
)
ORDER BY ${MARKET_COLUMNS[key]}`;
}
