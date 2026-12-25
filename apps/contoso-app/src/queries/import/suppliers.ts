import { daxMarket, type MarketFilters } from "./filters";

/**
 * Import → Importers: who imports and who makes what the market imports, and what happened to each, as the report's
 * `Suppliers` page counts it (docs/business-rules.md, Import market). Every query reads the filters of Import; every figure, change and status
 * is a measure of the model.
 */

/** How concentrated the market is: the share of the ten largest importers and manufacturers in both years, and the counts. */
export function concentrationQuery(filters: MarketFilters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "importers_top", [Top 10 Importers Share Latest Year],
        "importers_top_prior", [Top 10 Importers Share Prior Year],
        "importers_top_variance", [Variance Top 10 Importers Share Latest/Prior],
        "manufacturers_top", [Top 10 Manufacturers Share Latest Year],
        "manufacturers_top_prior", [Top 10 Manufacturers Share Prior Year],
        "importers", [Importers Count Latest Year],
        "importers_prior", [Importers Count Prior Year],
        "manufacturers", [Manufacturers Count Latest Year],
        "manufacturers_prior", [Manufacturers Count Prior Year]
    )${daxMarket(filters)}
)`;
}

export interface Concentration {
    importers_top: number | null;
    importers_top_prior: number | null;
    importers_top_variance: number | null;
    manufacturers_top: number | null;
    manufacturers_top_prior: number | null;
    importers: number | null;
    importers_prior: number | null;
    manufacturers: number | null;
    manufacturers_prior: number | null;
}

export type SupplierKind = "importer" | "manufacturer";

const SUPPLIER_COLUMN: Record<SupplierKind, string> = { importer: "customs_import[importer_name]", manufacturer: "customs_import[manufacturer_name]" };

/**
 * One row for each importer or manufacturer of either year: its status (1 new, 2 growing, 3 declining, 4 stopped) and
 * its words, the value of both years, the change, its share of the latest year and its packs, the largest value first.
 */
export function suppliersQuery(kind: SupplierKind, filters: MarketFilters): string {
    const column = SUPPLIER_COLUMN[kind];
    return `EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${column}${daxMarket(filters, "            ")},
            "@status", [Supplier Status Class],
            "@status_text", [Supplier Status Latest Year],
            "@value", [Import Value Latest Year],
            "@value_prior", [Import Value Prior Year],
            "@variance", [Variance Import Value Latest/Prior],
            "@index", [Index Import Value Latest/Prior],
            "@share", [Import Value Latest Year Share],
            "@packs", [Import Packs Latest Year]
        ),
        NOT ISBLANK([@value]) || NOT ISBLANK([@value_prior])
    ),
    "name", ${column},
    "status", [@status],
    "status_text", [@status_text],
    "value", [@value],
    "value_prior", [@value_prior],
    "variance", [@variance],
    "index", [@index],
    "share", [@share],
    "packs", [@packs]
)
ORDER BY [value] DESC, [value_prior] DESC, [name]`;
}

export interface Supplier {
    name: string | null;
    status: 1 | 2 | 3 | 4 | null;
    status_text: string | null;
    value: number | null;
    value_prior: number | null;
    variance: number | null;
    index: number | null;
    share: number | null;
    packs: number | null;
}
