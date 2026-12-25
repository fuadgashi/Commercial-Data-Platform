import { useState } from "react";

import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatEuro, formatWhole, words } from "@/lib/format";
import type { Unit } from "@/queries/distributors/overview";
import type { PlaceSales } from "@/queries/distributors/responsible";

import { AREAS, MAP_SIZE, TOWNS } from "./territory";
import { NOTE } from "./shared";

/** What the map colours: the route of each place, stronger with its sales, or the change against the plan or last year. */
export type MapView = "routes" | "plan" | "prior";

export type MapPlace = PlaceSales & { person: string };

/** The places whose names stand on the map, the larger ones that leave room for a name, some in short. */
const NAMED: Record<string, string> = Object.fromEntries(AREAS.map((a) => [a.name, a.name]));

/** A change of this size or more takes the full strength of the colour. */
const FULL_CHANGE = 0.3;

/**
 * The map of the country: each district as an area and each smaller town of the model as a point at its own place, so
 * every figure is the model's figure of one place. Under Route an area takes the colour of its agent or representative,
 * stronger with the size of its sales; against the plan and last year the area takes green or red, stronger with
 * the size of the change. With a person chosen the places of the others step back. The place under the pointer fills the
 * line under the map; a tap opens its side panel. The table of the places holds the same figures for the keyboard and a
 * screen reader.
 */
export function TerritoryMap({ places, view, chosen, colorOf, onOpen, unit = "value" }: {
    places: MapPlace[];
    /** The unit of the amounts: euro, or packs. */
    unit?: Unit;
    view: MapView;
    chosen: string | null;
    colorOf: (person: string) => string;
    onOpen: (place: string) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const [active, setActive] = useState<string | null>(null);
    const byPlace = new Map(places.map((p) => [p.place, p]));
    const max = Math.max(1, ...places.map((p) => p.sales ?? 0));

    const fill = (p: MapPlace | undefined) => {
        if (!p) return "var(--color-muted)";
        if (view === "routes") return `color-mix(in oklab, ${colorOf(p.person)} ${Math.round(14 + Math.sqrt(Math.max(0, p.sales ?? 0) / max) * 80)}%, var(--color-card))`;
        const [index, base] = view === "plan" ? [p.plan_index, p.plan] : [p.prior_index, p.prior];
        if (index === null || base === null || base <= 0) return "var(--color-muted)";
        const strength = 18 + Math.min(1, Math.abs(index) / FULL_CHANGE) * 67;
        return `color-mix(in oklab, var(--color-${index < 0 ? "bad" : "good"}) ${Math.round(strength)}%, var(--color-card))`;
    };
    const faded = (p: MapPlace | undefined) => (chosen !== null && p?.person !== chosen ? 0.22 : 1);
    const handlers = (place: string) => ({
        onPointerEnter: () => setActive(place),
        onClick: () => byPlace.has(place) && onOpen(place),
        className: byPlace.has(place) ? "cursor-pointer" : undefined,
    });

    const areas = AREAS.map((a) => ({ ...a, key: a.place ?? a.name, p: a.place === null ? undefined : byPlace.get(a.place) }));
    const activeArea = areas.find((a) => a.key === active);
    const shown = active === null ? undefined : byPlace.get(active);
    const change = (index: number | null, base: number | null) =>
        index === null || base === null || base <= 0 ? "–" : <span className={index < 0 ? "text-bad" : index > 0 ? "text-good" : ""}>{formatChange(index, culture)}</span>;

    return (
        <div className="flex flex-1 flex-col gap-2">
            <svg viewBox={`0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`} role="img" aria-label={t.mapAlt} className="mx-auto block max-h-[30rem] w-full flex-1" onPointerLeave={() => setActive(null)}>
                {areas.map((a) => <path key={a.key} d={a.path} {...handlers(a.key)} fill={fill(a.p)} opacity={faded(a.p)} stroke="var(--color-card)" strokeWidth={1.5} strokeLinejoin="round" />)}
                {activeArea && <path d={activeArea.path} fill="none" stroke="var(--color-signal)" strokeWidth={3} strokeLinejoin="round" pointerEvents="none" />}
                {TOWNS.map((town) => {
                    const p = byPlace.get(town.place);
                    if (!p || (p.sales === null && p.prior === null && p.plan === null)) return null;
                    const isActive = active === town.place;
                    return (
                        <g key={town.place} {...handlers(town.place)} opacity={faded(p)}>
                            <circle cx={town.x} cy={town.y} r={11} fill="transparent" />
                            <circle cx={town.x} cy={town.y} r={6} fill={fill(p)} stroke={isActive ? "var(--color-signal)" : view === "routes" ? colorOf(p.person) : "var(--color-muted-foreground)"} strokeWidth={isActive ? 3 : 1.5} />
                        </g>
                    );
                })}
                {areas.map((a) => a.p && NAMED[a.p.place] && (
                    <text key={a.key} x={a.x} y={a.y + 5} textAnchor="middle" fontSize={16} fontWeight={600} fill="var(--color-foreground)" stroke="var(--color-card)" strokeWidth={3.5} paintOrder="stroke" strokeLinejoin="round" opacity={faded(a.p)} pointerEvents="none">
                        {NAMED[a.p.place]}
                    </text>
                ))}
            </svg>
            <div className="flex min-h-12 items-center rounded-xl bg-muted/60 px-3 py-2 text-200 leading-200" aria-live="polite">
                {active === null ? (
                    <p className="text-muted-foreground">{t.mapHint}</p>
                ) : !shown ? (
                    <p className="text-muted-foreground"><span className="font-semibold text-foreground">{active}</span> · {t.noPerson}</p>
                ) : (
                    <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <p className="flex min-w-0 items-center gap-1.5">
                            <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorOf(shown.person) }} aria-hidden="true" />
                            <span className="truncate font-semibold text-foreground">{shown.place}</span>
                            <span className="text-muted-foreground">{shown.person}</span>
                        </p>
                        <p className="flex flex-wrap gap-x-3 font-numeric text-muted-foreground">
                            <span className="font-semibold text-foreground">{unit === "value" ? formatEuro(shown.sales, culture) : formatWhole(shown.sales, culture)}</span>
                            <span>{w.plan} {change(shown.plan_index, shown.plan)}</span>
                            <span>{new Date().getFullYear() - 1} {change(shown.prior_index, shown.prior)}</span>
                        </p>
                    </div>
                )}
            </div>
            <p className={NOTE}>
                {t.mapCredit}
            </p>
        </div>
    );
}
