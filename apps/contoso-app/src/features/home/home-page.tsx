import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { rowsOf } from "@/lib/rows";
import { briefing, connection, salesByMonth, salesYear } from "@/queries";
import { BriefingSections } from "./briefing";
import { HeroScrub } from "./hero-scrub";

function Skeleton({ className }: { className: string }) {
    return <div className={`animate-pulse rounded-card border border-border bg-card ${className}`} aria-busy="true" />;
}

function QueryError({ message }: { message: string }) {
    return (
        <div role="alert" className="rounded-card border border-destructive/40 bg-card p-6 text-300 leading-300 text-foreground">
            <ErrorText message={message} />
        </div>
    );
}

export function HomePage() {
    const [active, setActive] = useState<number | null>(null);

    const year = useSemanticModelQuery({ connection, query: salesYear.query });
    const months = useSemanticModelQuery({ connection, query: salesByMonth.query });
    const brief = useSemanticModelQuery({ connection, query: briefing.query });

    const heroFailed = [year.data, months.data].find((d) => d?.status === "error");
    const yearRow = rowsOf<salesYear.SalesYear>(year.data)[0];
    const briefRow = rowsOf<briefing.Briefing>(brief.data)[0];

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {heroFailed?.status === "error" ? (
                <QueryError message={heroFailed.error.message} />
            ) : !yearRow || !months.data ? (
                <Skeleton className="h-96" />
            ) : (
                <HeroScrub year={yearRow} months={rowsOf<salesByMonth.SalesMonth>(months.data)} active={active} onActiveChange={setActive} />
            )}

            {brief.data?.status === "error" ? (
                <QueryError message={brief.data.error.message} />
            ) : !briefRow ? (
                <>
                    <div className="grid grid-cols-1 gap-(--grid-gap) sm:grid-cols-2 xl:grid-cols-4">
                        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}
                    </div>
                    <Skeleton className="h-40" />
                </>
            ) : (
                <BriefingSections b={briefRow} />
            )}
        </div>
    );
}
