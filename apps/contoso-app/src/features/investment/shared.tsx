import type { ReactNode } from "react";

import { QueryError, Skeleton } from "@/features/contoso/parts";
import type { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, words } from "@/lib/format";
import type { Period } from "@/queries/contoso/period";

/** The look and the words that the pages of Investment share. */
export const CARD = "flex min-w-0 flex-col gap-4 rounded-card border border-border bg-card p-5";
export const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
export const NOTE = "text-100 leading-100 text-muted-foreground";

/** The viewer's language, the words of Investment and the words of the whole app. */
export function useWords(): { culture: string; t: ReturnType<typeof words>["investmentPage"]; w: ReturnType<typeof words> } {
    const { culture } = useViewer();
    const w = words(culture);
    return { culture, t: w.investmentPage, w };
}

/** The days of the period, as the line under the title of a side panel. */
export function periodText(period: Period, culture: string): string {
    return `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;
}

/** A query's error or its skeleton while it runs; null once it holds rows. */
export function waiting(data: ReturnType<typeof useSemanticModelQuery>["data"], height: string): ReactNode {
    if (data?.status === "error") return <QueryError message={data.error.message} />;
    if (!data) return <Skeleton className={height} />;
    return null;
}
