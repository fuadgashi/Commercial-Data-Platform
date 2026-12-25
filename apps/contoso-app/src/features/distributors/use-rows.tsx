import type { ReactNode } from "react";

import { QueryError, Skeleton } from "@/features/contoso/parts";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { rowsOf } from "@/lib/rows";
import { connection } from "@/queries";

/** The answer of a query as its rows, or what to show instead: the error, or a placeholder while it loads. */
export function useRows<T>(query: string, height: string): { rows: T[]; instead: ReactNode } {
    const result = useSemanticModelQuery({ connection, query });
    const instead = result.data?.status === "error" ? <QueryError message={result.data.error.message} /> : !result.data ? <Skeleton className={height} /> : null;
    return { rows: rowsOf<T>(result.data), instead };
}
