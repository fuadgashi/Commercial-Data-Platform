import { createContext, useContext } from "react";

import { NO_MARKET_FILTERS, type MarketFilters } from "@/queries/import/filters";

/**
 * The filters of the Import tabs, held once for the section: the header row sets them, and Market, Importers and
 * Our markets read them, so a change of tab keeps them.
 */
export interface ImportState {
    filters: MarketFilters;
    setFilters: (filters: MarketFilters) => void;
}

export const ImportContext = createContext<ImportState>({ filters: NO_MARKET_FILTERS, setFilters: () => undefined });

/** The filters of the Import tabs. */
export function useImport(): ImportState {
    return useContext(ImportContext);
}
