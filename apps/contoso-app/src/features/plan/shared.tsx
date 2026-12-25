import { useEffect, useState, type ReactNode } from "react";

import { QueryError, Skeleton } from "@/features/contoso/parts";
import type { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";
import type { DataSet } from "@/queries/plan/overview";

/** The look and the words that the pages of Plan share. */
export const CARD = "flex min-w-0 flex-col gap-4 rounded-card border border-border bg-card p-5";
export const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
export const NOTE = "text-100 leading-100 text-muted-foreground";

/** The viewer's language, the words of Plan and the words of the whole app. */
export function useWords(): { culture: string; t: ReturnType<typeof words>["planPage"]; w: ReturnType<typeof words> } {
    const { culture } = useViewer();
    const w = words(culture);
    return { culture, t: w.planPage, w };
}

/** A query's error or its skeleton while it runs; null once it holds rows. */
export function waiting(data: ReturnType<typeof useSemanticModelQuery>["data"], height: string): ReactNode {
    if (data?.status === "error") return <QueryError message={data.error.message} />;
    if (!data) return <Skeleton className={height} />;
    return null;
}

const KEY = "plan-data-set";

/**
 * The data set the pages of Plan read, Contoso's own sales (1) first: kept for the session, so a change of tab keeps
 * it, as the period of the Contoso tabs is kept.
 */
export function usePlanDataSet(): [DataSet, (set: DataSet) => void] {
    const [set, setSet] = useState<DataSet>(() => (sessionStorage.getItem(KEY) === "2" ? 2 : 1));
    useEffect(() => sessionStorage.setItem(KEY, String(set)), [set]);
    return [set, setSet];
}
