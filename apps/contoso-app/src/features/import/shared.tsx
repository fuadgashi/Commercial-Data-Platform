import type { ReactNode } from "react";

import { QueryError, Skeleton } from "@/features/contoso/parts";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, importFilters } from "@/queries";

/** The look and the words that the pages of Import share. */
export const CARD = "flex min-w-0 flex-col gap-4 rounded-card border border-border bg-card p-5";
export const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
export const NOTE = "text-100 leading-100 text-muted-foreground";

/** The viewer's language, the words of Import and the words of the whole app. */
export function useWords(): { culture: string; t: ReturnType<typeof words>["importPage"]; w: ReturnType<typeof words> } {
    const { culture } = useViewer();
    const w = words(culture);
    return { culture, t: w.importPage, w };
}

/** A query's error or its skeleton while it runs; null once it holds rows. */
export function waiting(data: ReturnType<typeof useSemanticModelQuery>["data"], height: string): ReactNode {
    if (data?.status === "error") return <QueryError message={data.error.message} />;
    if (!data) return <Skeleton className={height} />;
    return null;
}

/** The tone of a change as the model's colour of it reads: green up, red down, grey at zero; `rise` "bad" turns it round. */
export function toneOf(value: number | null, rise: "good" | "bad" = "good"): string {
    if (value === null || value === 0) return "text-muted-foreground";
    return (value > 0) === (rise === "good") ? "text-good" : "text-bad";
}

/** The latest customs year, or null while it loads. */
export function useCustomsYear(): number | null {
    const result = useSemanticModelQuery({ connection, query: importFilters.yearQuery });
    return rowsOf<{ year: number | null }>(result.data)[0]?.year ?? null;
}

