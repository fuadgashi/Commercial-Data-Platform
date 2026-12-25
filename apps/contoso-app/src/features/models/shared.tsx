import { useEffect, useRef, useState, type ReactNode } from "react";

import { QueryError, Skeleton } from "@/features/contoso/parts";
import type { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";

/** The look and the words that the pages of Models share. */
export const CARD = "flex min-w-0 flex-col gap-4 rounded-card border border-border bg-card p-5";
export const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
export const NOTE = "text-100 leading-100 text-muted-foreground";

/** The viewer's language, the words of Models and the words of the whole app. */
export function useWords(): { culture: string; t: ReturnType<typeof words>["modelsPage"]; w: ReturnType<typeof words> } {
    const { culture } = useViewer();
    const w = words(culture);
    return { culture, t: w.modelsPage, w };
}

/** A query's error or its skeleton while it runs; null once it holds rows. */
export function waiting(data: ReturnType<typeof useSemanticModelQuery>["data"], height: string): ReactNode {
    if (data?.status === "error") return <QueryError message={data.error.message} />;
    if (!data) return <Skeleton className={height} />;
    return null;
}

/**
 * The colours of four ranks of strength, the strongest first, as the report gives each group and quadrant its colour by
 * strength: the same colour for the same strength in every part of both pages. `fill` for the charts, `bg` for the keys.
 */
export const STRENGTH = [
    { bg: "bg-this-year", fill: "fill-this-year", stroke: "stroke-this-year" },
    { bg: "bg-plan", fill: "fill-plan", stroke: "stroke-plan" },
    { bg: "bg-last-year", fill: "fill-last-year", stroke: "stroke-last-year" },
    { bg: "bg-muted-foreground", fill: "fill-muted-foreground", stroke: "stroke-muted-foreground" },
] as const;

/** The size in pixels of an element, followed as it changes; zero until it is first measured. */
export function useSize<E extends HTMLElement>() {
    const ref = useRef<E>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setSize((s) => (Math.round(s.width) === Math.round(width) && Math.round(s.height) === Math.round(height) ? s : { width, height }));
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return { ref, ...size };
}
