import { useMemo, useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";

import { FilterMenu } from "@/features/contoso/parts";
import { ImportContext, useImport } from "@/hooks/import.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";
import { useCustomsYear } from "./shared";
import { rowsOf } from "@/lib/rows";
import { connection, importFilters } from "@/queries";
import { MARKET_KEYS, NO_MARKET_FILTERS, type MarketFilterKey, type MarketFilters } from "@/queries/import/filters";

/** Holds the filters of the Import tabs once, for the header row and the tabs. */
export function ImportProvider({ children }: { children: ReactNode }) {
    const [filters, setFilters] = useState<MarketFilters>(NO_MARKET_FILTERS);
    const value = useMemo(() => ({ filters, setFilters }), [filters]);
    return <ImportContext.Provider value={value}>{children}</ImportContext.Provider>;
}

/** One filter of Import as a pill, with the values the other chosen filters leave. */
function MarketFilter({ id, label, inSheet }: { id: MarketFilterKey; label: string; inSheet?: boolean }) {
    const { filters, setFilters } = useImport();
    const result = useSemanticModelQuery({ connection, query: importFilters.choicesQuery(id, filters) });
    const choices = rowsOf<Record<string, string | null>>(result.data)
        .map((r) => Object.values(r)[0])
        .filter((v): v is string => typeof v === "string" && v !== "");
    for (const v of filters[id]) if (!choices.includes(v)) choices.push(v);
    return <FilterMenu inSheet={inSheet} label={label} choices={choices} chosen={filters[id]} onChange={(chosen) => setFilters({ ...filters, [id]: chosen })} />;
}

/** The five filters of the Import tabs, and the button that clears them, in the header row or in the sheet of the top line. */
export function ImportFilters({ inSheet }: { inSheet?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const { filters, setFilters } = useImport();
    const anyChosen = MARKET_KEYS.some((k) => filters[k].length > 0);
    return (
        <>
            {MARKET_KEYS.map((k) => <MarketFilter key={k} id={k} label={w.importPage.filter[k]} inSheet={inSheet} />)}
            {anyChosen && (
                <button
                    type="button"
                    onClick={() => setFilters(NO_MARKET_FILTERS)}
                    className="rounded-full px-2.5 py-1.5 pointer-coarse:min-h-11 text-200 leading-200 font-semibold text-brand-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {w.clearFilters}
                </button>
            )}
        </>
    );
}

/**
 * The header row of the Import tabs, under the tabs: the latest customs year against the year before in place of the
 * period, as a customs record carries a year and no date, then the five filters of the report's market pages,
 * unless the filters are in the sheet of the top line.
 */
export function ImportHeaderRow({ filtersInSheet }: { filtersInSheet: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.importPage;
    const year = useCustomsYear();
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-2.5 text-200 leading-200 sm:px-6 lg:px-10">
            <span className="flex min-w-0 items-center gap-2">
                <CalendarDays className="icon-size-200 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate text-muted-foreground">
                    <span className="font-bold text-foreground">{year === null ? t.customsYear : `${t.customsYear} ${year}`}</span>
                    {" · "}
                    {year === null ? t.againstYearBefore : `${t.against} ${year - 1}`}
                </span>
            </span>
            {!filtersInSheet && (
                <>
                    <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
                    <ImportFilters />
                </>
            )}
        </div>
    );
}
