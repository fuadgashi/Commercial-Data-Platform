import { daxText } from "../contoso/filters";
import { daxMarket, type MarketFilters } from "./filters";

/**
 * Import → Our markets: Contoso's share of the markets of its own families, as the report's `Families` page
 * counts it (docs/business-rules.md, Import market). A market is the market family of Contoso's items; the share is in packs,
 * the distributors' sell-out over itself and the imports. Every query reads the filters of Import; the segment and the
 * class group narrow Contoso's sell-out too, the other filters the imports only. Every figure is a measure of the model.
 */

/** Contoso's share of all its markets, in the latest customs year and expected for this year, with the packs of each side. */
export function figuresQuery(filters: MarketFilters): string {
    return `EVALUATE
CALCULATETABLE(
    ROW(
        "share", [Contoso Market Share Market Year],
        "share_expected", [Contoso Market Share Expected Year],
        "sell_out", [Sell-out Packs Market Year],
        "sell_out_expected", [Sell-out Packs Expected Year],
        "imports", [Import Packs Contoso Market Latest Year],
        "imports_prior", [Import Packs Contoso Market Prior Year],
        "imports_index", [Index Import Packs Contoso Market Latest/Prior],
        "price", [Import Price Contoso Market Latest Year],
        "importers", [Importers Count Contoso Market Latest Year]
    )${daxMarket(filters)}
)`;
}

export interface Figures {
    share: number | null;
    share_expected: number | null;
    sell_out: number | null;
    sell_out_expected: number | null;
    imports: number | null;
    imports_prior: number | null;
    imports_index: number | null;
    price: number | null;
    importers: number | null;
}

/**
 * One row for each of Contoso's markets with imports or a sell-out: the imports in packs with their change, the value
 * per pack, the importers, Contoso's sell-out, and its share in the latest customs year and expected for this year; the
 * largest market first.
 */
export function marketsQuery(filters: MarketFilters): string {
    return `EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            'item'[market_family],
            FILTER(VALUES('item'[market_family]), NOT ISBLANK('item'[market_family]))${daxMarket(filters, "            ")},
            "@imports", [Import Packs Contoso Market Latest Year],
            "@imports_prior", [Import Packs Contoso Market Prior Year],
            "@imports_index", [Index Import Packs Contoso Market Latest/Prior],
            "@price", [Import Price Contoso Market Latest Year],
            "@importers", [Importers Count Contoso Market Latest Year],
            "@sell_out", [Sell-out Packs Market Year],
            "@sell_out_expected", [Sell-out Packs Expected Year],
            "@share", [Contoso Market Share Market Year],
            "@share_expected", [Contoso Market Share Expected Year]
        ),
        NOT ISBLANK([@imports]) || NOT ISBLANK([@sell_out])
    ),
    "name", 'item'[market_family],
    "imports", [@imports],
    "imports_prior", [@imports_prior],
    "imports_index", [@imports_index],
    "price", [@price],
    "importers", [@importers],
    "sell_out", [@sell_out],
    "sell_out_expected", [@sell_out_expected],
    "share", [@share],
    "share_expected", [@share_expected]
)
ORDER BY [imports] DESC, [name]`;
}

export interface Market {
    name: string | null;
    imports: number | null;
    imports_prior: number | null;
    imports_index: number | null;
    price: number | null;
    importers: number | null;
    sell_out: number | null;
    sell_out_expected: number | null;
    share: number | null;
    share_expected: number | null;
}

export type InsideKind = "manufacturer" | "product";

const INSIDE_COLUMN: Record<InsideKind, string> = { manufacturer: "customs_import[manufacturer_name]", product: "customs_import[product_name]" };

/** Inside one market: its manufacturers or its products, with the packs imported and the value per pack, the largest first. */
export function insideQuery(market: string, kind: InsideKind, filters: MarketFilters): string {
    const column = INSIDE_COLUMN[kind];
    return `EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            ${column},
            TREATAS({ ${daxText(market)} }, 'item'[market_family])${daxMarket(filters, "            ")},
            "@packs", [Import Packs Contoso Market Latest Year],
            "@price", [Import Price Contoso Market Latest Year]
        ),
        NOT ISBLANK([@packs])
    ),
    "name", ${column},
    "packs", [@packs],
    "price", [@price]
)
ORDER BY [packs] DESC, [name]`;
}

export interface Inside {
    name: string | null;
    packs: number | null;
    price: number | null;
}
