import { createContext, useContext } from "react";

import { NO_FILTERS, type Filters } from "@/queries/contoso/filters";
import { thisMonth, type Period } from "@/queries/contoso/period";

/**
 * The period and the filters of the Contoso tabs, held once for the section: the header row sets
 * them, and Sales, Items and Retailers read them, so a change of tab keeps them.
 */
export interface ContosoState {
    period: Period;
    filters: Filters;
    setPeriod: (period: Period) => void;
    setFilters: (filters: Filters) => void;
}

export const ContosoContext = createContext<ContosoState>({
    period: thisMonth(),
    filters: NO_FILTERS,
    setPeriod: () => undefined,
    setFilters: () => undefined,
});

/** The period and the filters of the Contoso tabs. */
export function useContoso(): ContosoState {
    return useContext(ContosoContext);
}
