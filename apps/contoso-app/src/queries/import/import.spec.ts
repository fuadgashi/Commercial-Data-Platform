import { describe, expect, it } from "vitest";

import { choicesQuery, daxMarket, NO_MARKET_FILTERS } from "./filters";
import { figuresQuery, productsQuery, segmentsQuery, splitQuery } from "./overview";
import { figuresQuery as oursFigures, insideQuery, marketsQuery } from "./ours";
import { concentrationQuery, suppliersQuery } from "./suppliers";

const filters = { ...NO_MARKET_FILTERS, segment: ["Card \"A\""], importer: ["Imp"] };
const SEGMENT = "TREATAS({ \"Card \"\"A\"\"\" }, customs_import[primary_segment])";
const IMPORTER = "TREATAS({ \"Imp\" }, customs_import[importer_name])";

describe("import", () => {
    it("puts every chosen filter on its customs column, and leaves one out for its own choices", () => {
        expect(daxMarket(NO_MARKET_FILTERS)).toBe("");
        expect(daxMarket(filters)).toContain(SEGMENT);
        expect(daxMarket(filters)).toContain(IMPORTER);
        const choices = choicesQuery("importer", filters);
        expect(choices).toContain("VALUES(customs_import[importer_name])");
        expect(choices).toContain(SEGMENT);
        expect(choices).not.toContain(IMPORTER);
    });

    it("reads every query of the section in the filters", () => {
        for (const q of [
            figuresQuery(filters),
            splitQuery("classGroup", filters),
            segmentsQuery(filters),
            productsQuery(filters),
            concentrationQuery(filters),
            suppliersQuery("importer", filters),
            oursFigures(filters),
            marketsQuery(filters),
            insideQuery("M", "product", filters),
        ]) {
            expect(q).toContain(SEGMENT);
        }
    });

    it("reads the market of the two customs years with the bridge from the model", () => {
        const q = figuresQuery(NO_MARKET_FILTERS);
        for (const m of ["Import Value Latest Year", "Import Value Prior Year", "Index Import Value Latest/Prior", "Import Price Latest Year", "Importers Count Latest Year", "Import Bridge Packs", "Import Bridge Price", "Import Bridge New Products", "Import Bridge Dropped Products"]) {
            expect(q).toContain(`[${m}]`);
        }
        expect(splitQuery("country", NO_MARKET_FILTERS)).toContain("\"name\", customs_import[origin_country]");
        expect(segmentsQuery(NO_MARKET_FILTERS)).toContain("[Leading Importer Latest Year]");
        expect(productsQuery(NO_MARKET_FILTERS)).toContain("[Import Value Change Size]");
    });

    it("reads the status and the concentration of the importers and manufacturers", () => {
        expect(suppliersQuery("manufacturer", NO_MARKET_FILTERS)).toContain("\"name\", customs_import[manufacturer_name]");
        expect(suppliersQuery("importer", NO_MARKET_FILTERS)).toContain("[Supplier Status Class]");
        expect(concentrationQuery(NO_MARKET_FILTERS)).toContain("[Variance Top 10 Importers Share Latest/Prior]");
    });

    it("reads Contoso's markets by the items' market family", () => {
        expect(marketsQuery(NO_MARKET_FILTERS)).toContain("\"name\", 'item'[market_family]");
        expect(oursFigures(NO_MARKET_FILTERS)).toContain("[Contoso Market Share Expected Year]");
        expect(insideQuery("M \"x\"", "manufacturer", NO_MARKET_FILTERS)).toContain("TREATAS({ \"M \"\"x\"\"\" }, 'item'[market_family])");
    });
});
