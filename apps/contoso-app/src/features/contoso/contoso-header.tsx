import { useMemo, useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";

import { ContosoContext, useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";
import { NO_FILTERS, type Filters } from "@/queries/contoso/filters";
import { thisMonth, type Period } from "@/queries/contoso/period";

import { FilterBar } from "./parts";
import { PeriodBar, PeriodLabel } from "./period-picker";

/** Holds the period and the filters of the Contoso tabs once, for the header row and the tabs. The tabs open on this month. */
export function ContosoProvider({ children }: { children: ReactNode }) {
    const [period, setPeriod] = useState<Period>(() => thisMonth());
    const [filters, setFilters] = useState<Filters>(NO_FILTERS);
    const value = useMemo(() => ({ period, filters, setPeriod, setFilters }), [period, filters]);
    return <ContosoContext.Provider value={value}>{children}</ContosoContext.Provider>;
}

/**
 * The header row of the Contoso tabs, under the tabs: the period in words with its dates, and the four
 * filters. In a window of 1024 pixels or more the header stays at
 * the top while the page scrolls, so the filters stay in sight; in a narrower window (`filtersInSheet`) the
 * filters are in the sheet of the top line. The pages of the
 * distributors (`sellOut`) share the period and the filters on the items. The stock (`today`) is today's whatever
 * the period, so its row names today in place of the period and keeps the filters on the items. The plan (`year`) is
 * the whole year's, so its row names the year in place of the period. A page with its own window (`fixed`), such as the
 * models, names that window in place of the period.
 */
export function ContosoHeaderRow({ sellOut, today, year, fixed, filtersInSheet }: { sellOut?: boolean; filtersInSheet: boolean; today?: boolean; year?: boolean; fixed?: { title: string; note: string } }) {
    const { culture } = useViewer();
    const w = words(culture);
    const { period, filters, setFilters } = useContoso();
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-2.5 text-200 leading-200 sm:px-6 lg:px-10">
            <span className="flex min-w-0 items-center gap-2">
                <CalendarDays className="icon-size-200 shrink-0 text-muted-foreground" aria-hidden="true" />
                {fixed ? (
                    <span className="truncate text-muted-foreground">
                        <span className="font-bold text-foreground">{fixed.title}</span>
                        {" · "}
                        {fixed.note}
                    </span>
                ) : today || year ? (
                    <span className="truncate text-muted-foreground">
                        <span className="font-bold text-foreground">{today ? w.stockPage.today : `${w.planPage.yearLabel} ${new Date().getFullYear()}`}</span>
                        {" · "}
                        {today ? w.stockPage.todayNote : w.planPage.yearNote}
                    </span>
                ) : (
                    <PeriodLabel period={period} />
                )}
            </span>
            {!filtersInSheet && <FilterBar period={period} filters={filters} sellOut={sellOut} onChange={setFilters} />}
        </div>
    );
}

/** The filters of the Contoso tabs in the sheet of the top line, under the period on a page whose period the user chooses (`withPeriod`). */
export function ContosoFilters({ sellOut, withPeriod }: { sellOut?: boolean; withPeriod: boolean }) {
    const { period, filters, setPeriod, setFilters } = useContoso();
    return (
        <>
            {withPeriod && <PeriodBar inSheet period={period} onChange={setPeriod} />}
            <FilterBar inSheet period={period} filters={filters} sellOut={sellOut} onChange={setFilters} />
        </>
    );
}
