import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";

import { Block, SidePanel } from "@/features/contoso/partners-page";
import { Bars, Dot } from "@/features/contoso/parts";
import { PeriodBar } from "@/features/contoso/period-picker";
import { Switch } from "@/features/contoso/retailers";
import { Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatPercent, formatShare, formatWhole, shortItemNames, toModelDate, words } from "@/lib/format";
import { distributorsOverview, distributorsResponsible } from "@/queries";
import type { DistributorFile, Unit } from "@/queries/distributors/overview";
import type { GroupProduct, GroupSales, PageFilters, PeopleOfPlace, PlaceRetailer, PlaceSales, ProductReach, Team } from "@/queries/distributors/responsible";
import type { Period } from "@/queries/contoso/period";

import { TerritoryMap, type MapPlace, type MapView } from "./territory-map";
import { ChosenPill, SalesBoard, SearchBox } from "./sales-board";
import { CARD, HEAD, LIST_BOX, LIST_HEAD, matches, NOTE, ordered, ROW_BUTTON, type Sort, TITLE } from "./shared";
import { SortHead } from "./sort";
import { useRows } from "./use-rows";

const COLORS = 5;

/** A share on a bar of 0 to 100% with its figure, as the reach of the side panel. */
function ShareBar({ share, culture }: { share: number | null; culture: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <span className="block h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-this-year" style={{ width: `${Math.min(1, share ?? 0) * 100}%` }} /></span>
            <span className="w-8 text-right font-numeric font-semibold text-foreground">{formatShare(share ?? 0, culture)}</span>
        </span>
    );
}

/** An amount in the unit of the page: euro, or packs. */
const amountOf = (unit: Unit | undefined, culture: string) => (v: number | null) => (unit === "packs" ? formatWhole(v, culture) : formatEuro(v, culture));

/** The sales of this year with the change against the same days last year under them. */
function SalesWithChange({ sales, prior, index, culture, unit }: { sales: number | null; prior: number | null; index: number | null; culture: string; unit?: Unit }) {
    return (
        <span className="grid text-right font-numeric text-foreground">
            {amountOf(unit, culture)(sales)}
            {sales !== null && prior !== null && <span className="text-[10px] leading-3"><Percent value={index} base={prior} /></span>}
        </span>
    );
}

/** The two lists of the side panel of a place share these columns: the name in full, on a phone on a line of its own, the reach, the count and the sales. */
const PANEL_GRID = "grid grid-cols-[minmax(0,1fr)_5.25rem_4.75rem_4.75rem] items-center gap-x-2.5 max-sm:grid-cols-3 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";
/** A name that may break after each "+" of its strength. */
const breakable = (name: string) => name.replaceAll("+", "+\u200b");
/** The colour of a person, by the number of the code (`AG1`, `FR1`), so a filter or a choice never repaints it. */
const colorOf = (person: string) => `var(--color-route-${((Number(/\d+/.exec(person)?.[0] ?? 1) - 1) % COLORS) + 1})`;
const hasFigures = (p: PlaceSales) => p.sales !== null || p.prior !== null || p.plan !== null;

function ColorDot({ person }: { person: string }) {
    return <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorOf(person) }} aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------
// The map

/** Where the sales go: the map with what it colours chosen above it, and the key of its colours. */
function MapCard({ places, instead, view, onView, chosen, onOpen, unit }: { places: MapPlace[]; instead: ReactNode; view: MapView; onView: (view: MapView) => void; chosen: string | null; onOpen: (place: string) => void; unit: Unit }) {
    const { culture } = useViewer();
    const t = words(culture).responsiblePage;
    const people = Array.from(new Set(places.map((p) => p.person))).sort();
    const changes = [["bg-bad", t.below], ["bg-good", t.above], ["bg-muted", t.noCompare]] as const;
    return (
        <section className={`${CARD} gap-3`} aria-label={t.map}>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div>
                    <h2 className={TITLE}>{t.map}</h2>
                    <p className={NOTE}>{t.mapNote[view]}</p>
                </div>
                <Switch label={t.map} value={view} onChange={onView} options={[{ id: "routes", label: t.routes }, { id: "plan", label: t.againstPlan }, { id: "prior", label: `${t.against} ${new Date().getFullYear() - 1}` }]} />
            </div>
            {instead ?? (
                <>
                    <ul className={`flex flex-wrap gap-x-4 gap-y-1 ${HEAD}`}>
                        {view === "routes"
                            ? people.map((p) => <li key={p} className={`flex items-center gap-1.5 ${chosen !== null && chosen !== p ? "opacity-40" : ""}`}><ColorDot person={p} />{p}</li>)
                            : changes.map(([color, label]) => <li key={label} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-sm ${color}`} aria-hidden="true" />{label}</li>)}
                    </ul>
                    <TerritoryMap places={places} view={view} chosen={chosen} colorOf={colorOf} onOpen={onOpen} unit={unit} />
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The places

/** The retailers won and lost as small text, the won in green and the lost in red; nothing when neither moved. */
function WonLost({ won, lost }: { won: number | null; lost: number | null }) {
    const { culture } = useViewer();
    if (!won && !lost) return null;
    return (
        <span className="text-[10px] leading-3 font-semibold whitespace-nowrap">
            <span className={won ? "text-good" : "text-muted-foreground"}>+{formatWhole(won ?? 0, culture)}</span>
            <span className="text-muted-foreground"> · </span>
            <span className={lost ? "text-bad" : "text-muted-foreground"}>−{formatWhole(lost ?? 0, culture)}</span>
        </span>
    );
}

/** The columns of numbers of the coverage share one width: the coverage on a phone, three from a tablet up. */
const COVERAGE_GRID = "grid grid-cols-[minmax(0,1fr)_6.25rem] items-center gap-x-3 md:grid-cols-[minmax(0,1fr)_repeat(3,6.25rem)]";

type CoverageKey = "retailers" | "coverage" | "products";

/**
 * How the retailers of a place moved against the same days last year, on one scale for every place: the ones won in
 * green and the ones lost in red, side by side, with their counts beside them.
 */
function RetailerBar({ won, lost, max }: { won: number | null; lost: number | null; max: number }) {
    const share = (v: number) => `${(Math.max(0, v) / max) * 100}%`;
    const gained = won ?? 0, gone = lost ?? 0;
    return (
        <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-2 w-full max-w-72 gap-0.5" aria-hidden="true">
                {gained > 0 && <span className="h-full rounded-l-full bg-good" style={{ width: share(gained) }} />}
                {gone > 0 && <span className={`h-full rounded-r-full bg-bad ${gained > 0 ? "" : "rounded-l-full"}`} style={{ width: share(gone) }} />}
            </span>
            <WonLost won={won} lost={lost} />
        </span>
    );
}

/**
 * Cover of Sales by place: each place with the bar of the retailers won and lost, its retailers, the share of
 * every retailer known there that bought and its products, this year on top and the same days last year with the change
 * below. Each head and the bar explain their figures under the pointer. A tap on the head of a column
 * orders by it, the highest first, a second tap the other way round; until then the order of the map.
 */
function CoverageList({ list, onOpen }: { list: MapPlace[]; onOpen: (place: string) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const [sort, setSort] = useState<{ key: CoverageKey; descending: boolean } | null>(null);
    const rows = sort === null ? list : [...list].sort((a, b) => ((a[sort.key] ?? -Infinity) - (b[sort.key] ?? -Infinity)) * (sort.descending ? -1 : 1));
    const max = Math.max(1, ...list.map((p) => (p.retailers_new ?? 0) + (p.retailers_lost ?? 0)));
    const head = (key: CoverageKey, label: string, tip: string, wide?: boolean) => {
        const active = sort?.key === key;
        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
        return (
            <button
                type="button"
                onClick={() => setSort({ key, descending: active ? !sort.descending : true })}
                title={`${tip}\n${w.sortBy} ${label}`}
                aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
                className={`pointer-coarse:min-w-11 pointer-coarse:min-h-11 ${wide ? "hidden md:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded text-right whitespace-nowrap outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
            >
                {label}
                <Arrow className={`size-3 shrink-0 ${active ? "" : "invisible"}`} aria-hidden="true" />
            </button>
        );
    };
    const below = "text-[10px] leading-3 text-muted-foreground";
    return (
        <>
            <div className={`${COVERAGE_GRID} sticky top-0 z-10 items-end border-b border-strong-border bg-card px-2 pb-2 ${HEAD}`}>
                <span>{t.place} ({formatWhole(rows.length, culture)})</span>
                {head("retailers", w.distributorsPage.retailers, t.tipRetailers, true)}
                {head("coverage", t.coverageShare, t.tipCoverage)}
                {head("products", t.products, t.tipProductsSold, true)}
            </div>
            <ul>
                {rows.map((p) => (
                    <li key={p.place} className="border-b border-border last:border-b-0">
                        <button type="button" aria-haspopup="dialog" onClick={() => onOpen(p.place)} className={`pointer-coarse:min-h-11 ${COVERAGE_GRID} ${ROW_BUTTON} py-2 text-200 leading-200`}>
                            <span className="grid min-w-0 gap-1.5">
                                <span className="flex min-w-0 items-center gap-1.5"><ColorDot person={p.person} /><span className="truncate font-semibold text-foreground">{p.place}</span><span className={NOTE}>{p.person}</span></span>
                                <span title={t.tipBar}><RetailerBar won={p.retailers_new} lost={p.retailers_lost} max={max} /></span>
                            </span>
                            <span className="hidden text-right font-numeric text-foreground md:grid" title={t.tipRetailers}>
                                <span className="font-semibold">{formatWhole(p.retailers, culture)}</span>
                                <span className={below}>{formatWhole(p.retailers_prior, culture)} {p.retailers !== null && p.retailers_prior !== null && <Percent value={p.retailers_index} base={p.retailers_prior} />}</span>
                            </span>
                            <span className="grid text-right font-numeric text-foreground" title={t.tipCoverage}>
                                <span className="font-semibold">{p.retailers_total ? formatPercent(p.coverage ?? 0, culture) : "–"}</span>
                                {p.retailers_total ? <span className={`${below} whitespace-nowrap`}>{formatWhole(p.retailers, culture)} {t.outOf} {formatWhole(p.retailers_total, culture)}</span> : null}
                            </span>
                            <span className="hidden text-right font-numeric text-foreground md:grid" title={t.tipProductsSold}>
                                <span className="font-semibold">{formatWhole(p.products, culture)}</span>
                                <span className={below}>{formatWhole(p.products_prior, culture)} {p.products !== null && p.products_prior !== null && <Percent value={p.products_index} base={p.products_prior} />}</span>
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
}

/** The columns of numbers share one width: two on a phone, four from a tablet up. */
const PLACES_GRID = "grid grid-cols-[minmax(0,1fr)_5.25rem_5.25rem] items-center gap-x-3 md:grid-cols-[minmax(0,1fr)_repeat(3,5.25rem)]";

/**
 * Sales by place: the places of every person or of the chosen one in a short box that scrolls, under a search, in
 * the order of the map: the largest sales first, or the places furthest behind the plan or last year first. A switch
 * shows the coverage (Cover, first) or the sales. A tap on a row opens its side panel.
 */
function PlacesCard({ places, instead, view, chosen, onOpen, unit }: { places: MapPlace[]; instead: ReactNode; view: MapView; chosen: string | null; onOpen: (place: string) => void; unit: Unit }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const [search, setSearch] = useState("");
    const [show, setShow] = useState<"coverage" | "sales">("coverage");
    const year = new Date().getFullYear();
    const euro = amountOf(unit, culture);
    const list = places.filter((p) => hasFigures(p) && (chosen === null || p.person === chosen));
    const max = Math.max(1, ...list.flatMap((p) => [p.sales ?? 0, p.prior ?? 0, p.plan ?? 0]));
    const gap = (p: MapPlace) => (view === "plan" ? p.plan_gap : p.prior_gap) ?? Number.MAX_VALUE;
    const ordered = view === "routes" ? list : [...list].sort((a, b) => gap(a) - gap(b));
    const shown = ordered.filter((p) => matches(p.place, search));
    return (
        <section className={`${CARD} gap-3`} aria-label={t.places}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div>
                    <h2 className={TITLE}>{t.places}</h2>
                    <p className={NOTE}>{chosen !== null && <span className="font-semibold text-signal">{chosen} · </span>}{t.placesNote[view]}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Switch label={t.show} options={[{ id: "coverage", label: t.coverage }, { id: "sales", label: t.salesView }]} value={show} onChange={setShow} />
                    <SearchBox label={t.searchPlace} value={search} onChange={setSearch} />
                </div>
            </div>
            {show === "coverage" && !instead && (
                <p className={`flex flex-wrap items-center gap-x-3 ${NOTE}`}>
                    <span className="inline-flex items-center gap-1.5"><Dot series="this" />{year}</span>
                    <span className="inline-flex items-center gap-1.5"><Dot series="last" />{year - 1}</span>
                    <span>{t.coverageNote}</span>
                    <span className="inline-flex items-center gap-1.5" title={t.tipBar}>
                        <span className="inline-block h-2 w-3 rounded-full bg-good" aria-hidden="true" />{t.barWon}
                        <span className="ml-1.5 inline-block h-2 w-3 rounded-full bg-bad" aria-hidden="true" />{t.barLost}
                    </span>
                </p>
            )}
            {instead ?? (show === "coverage" ? (
                <div className="max-h-96 overflow-y-auto overscroll-contain" tabIndex={0}>
                    <CoverageList list={shown} onOpen={onOpen} />
                    {shown.length === 0 && <p className={`px-2 py-3 ${NOTE}`}>{search ? w.filterNothing : w.distributorsPage.noSales}</p>}
                </div>
            ) : (
                <div className="max-h-96 overflow-y-auto overscroll-contain" tabIndex={0}>
                    <div className={`${PLACES_GRID} sticky top-0 z-10 items-end border-b border-strong-border bg-card px-2 pb-2 ${HEAD}`}>
                        <span>{t.place} ({formatWhole(shown.length, culture)})</span>
                        <span className="flex items-center justify-end gap-1.5"><Dot series="this" />{year}</span>
                        <span className="flex items-center justify-end gap-1.5"><Dot series="plan" />{w.plan}</span>
                        <span className="hidden items-center justify-end gap-1.5 md:flex"><Dot series="last" />{year - 1}</span>
                    </div>
                    <ul>
                        {shown.map((p) => (
                            <li key={p.place} className="border-b border-border last:border-b-0">
                                <button type="button" aria-haspopup="dialog" onClick={() => onOpen(p.place)} className={`pointer-coarse:min-h-11 ${PLACES_GRID} ${ROW_BUTTON} py-1.5 text-200 leading-200`}>
                                    <span className="grid min-w-0 gap-1">
                                        <span className="flex min-w-0 items-center gap-1.5"><ColorDot person={p.person} /><span className="truncate font-semibold text-foreground">{p.place}</span><span className={NOTE}>{p.person}</span></span>
                                        <Bars f={p} max={max} withPlan />
                                    </span>
                                    <span className="text-right font-numeric font-semibold whitespace-nowrap text-foreground">{euro(p.sales)}</span>
                                    <span className="grid text-right font-numeric whitespace-nowrap text-foreground">
                                        {euro(p.plan)}
                                        {p.sales !== null && p.plan !== null && <span className="text-[10px] leading-3"><Percent value={p.plan_index} base={p.plan} /></span>}
                                    </span>
                                    <span className="hidden text-right font-numeric whitespace-nowrap text-foreground md:grid">
                                        {euro(p.prior)}
                                        {p.sales !== null && p.prior !== null && <span className="text-[10px] leading-3"><Percent value={p.prior_index} base={p.prior} /></span>}
                                    </span>
                                </button>
                            </li>
                        ))}
                        {shown.length === 0 && <li className={`px-2 py-3 ${NOTE}`}>{search ? w.filterNothing : w.distributorsPage.noSales}</li>}
                    </ul>
                </div>
            ))}
        </section>
    );
}

type RetailerKey = "name" | "product_share" | "products" | "sales";

/**
 * The retailers of a place, as Reach of the products the other way round: each retailer with the share of the products sold
 * in the place that it bought, as a bar, their number and its sales with the change against the same days last year, under
 * a search by name. First the widest; a tap on the head of a column orders by it, the highest first, a second tap the
 * other way round. A retailer that bought last year only stays in the list.
 */
function PlaceRetailers({ team, place, period, filters }: { team: Team; place: string; period: Period; filters: PageFilters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const t = w.responsiblePage;
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort<RetailerKey>>({ key: "product_share", descending: true });
    const { rows, instead } = useRows<PlaceRetailer>(distributorsResponsible.placeRetailersQuery(team, place, period, filters), "h-72");
    if (instead) return instead;
    const named = rows.map((r) => ({ ...r, label: r.outlet_key === null ? d.cause.no_retailer.name : r.name ?? d.noRetailerName }));
    const shown = ordered(named.filter((r) => matches(r.label, search)), sort, (r, key) => (key === "name" ? r.label : r[key]), culture);
    const year = new Date().getFullYear();
    return (
        <div className="grid gap-2">
            <p className={NOTE}>{t.productReachNote}</p>
            <SearchBox label={d.searchRetailerName} value={search} onChange={setSearch} />
            <div className={LIST_BOX} tabIndex={0}>
                <div className={`${PANEL_GRID} ${LIST_HEAD}`}>
                    <SortHead id="name" label={`${w.colRetailers} (${formatWhole(shown.length, culture)})`} sort={sort} onSort={setSort} />
                    <SortHead id="product_share" label={t.reach} sort={sort} onSort={setSort} tip={t.tipProductShare} />
                    <SortHead id="products" label={w.tabItems} sort={sort} onSort={setSort} tip={t.tipProducts} end />
                    <SortHead id="sales" label={String(year)} sort={sort} onSort={setSort} end><Dot series="this" /></SortHead>
                </div>
                <ul>
                    {shown.map((r) => (
                        <li key={r.outlet_key ?? ""} className={`${PANEL_GRID} border-b border-border px-3 py-1.5 text-100 leading-100 last:border-b-0`}>
                            <span className={`break-words ${r.name === null ? "text-muted-foreground" : "font-semibold text-foreground"}`}>{r.label}</span>
                            <span title={r.products !== null && r.products_place !== null ? `${formatWhole(r.products, culture)} ${t.outOf} ${formatWhole(r.products_place, culture)}` : undefined}><ShareBar share={r.product_share} culture={culture} /></span>
                            <span className="text-right font-numeric text-muted-foreground">{formatWhole(r.products ?? 0, culture)}</span>
                            <SalesWithChange sales={r.sales} prior={r.prior} index={r.prior_index} culture={culture} unit={filters.unit} />
                        </li>
                    ))}
                    {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{w.filterNothing}</li>}
                </ul>
            </div>
        </div>
    );
}

type ReachKey = "name" | "reach" | "retailers" | "sales";

/**
 * Reach of the products: each product of a place with the share of the retailers of the place that bought it, as a bar,
 * their number and the sales of the product there with the change against the same days last year, under a search by
 * product. First the widest reach; a tap on the head of a column orders by it, the highest first, a second tap the other
 * way round. A product with a plan and no sale stands at zero.
 */
function PlaceReach({ team, place, period, filters }: { team: Team; place: string; period: Period; filters: PageFilters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort<ReachKey>>({ key: "reach", descending: true });
    const { rows, instead } = useRows<ProductReach>(distributorsResponsible.placeReachQuery(team, place, period, filters), "h-72");
    if (instead) return instead;
    if (rows.length === 0) return <p className="text-200 leading-200 text-muted-foreground">{w.distributorsPage.noSales}</p>;
    const names = shortItemNames(rows.map((r) => r.description ?? w.filterBlank));
    const named = rows.map((r, i) => ({ ...r, name: names[i] }));
    const shown = ordered(named.filter((r) => matches(r.description, search)), sort, (r, key) => (key === "name" ? r.name : (r[key] ?? 0)), culture);
    const year = new Date().getFullYear();
    return (
        <div className="grid gap-2">
            <p className={NOTE}>{t.reachNote}</p>
            <SearchBox label={w.distributorsPage.searchItem} value={search} onChange={setSearch} />
            <div className={LIST_BOX} tabIndex={0}>
                <div className={`${PANEL_GRID} ${LIST_HEAD}`}>
                    <SortHead id="name" label={`${w.itemColumn} (${formatWhole(shown.length, culture)})`} sort={sort} onSort={setSort} />
                    <SortHead id="reach" label={t.reach} sort={sort} onSort={setSort} />
                    <SortHead id="retailers" label={w.distributorsPage.retailers} sort={sort} onSort={setSort} end />
                    <SortHead id="sales" label={String(year)} sort={sort} onSort={setSort} end><Dot series="this" /></SortHead>
                </div>
                <ul>
                    {shown.map((r) => (
                        <li key={r.item_no} className={`${PANEL_GRID} border-b border-border px-3 py-1.5 text-100 leading-100 last:border-b-0`}>
                            <span className="font-semibold break-words text-foreground" title={r.description ?? undefined}>{breakable(r.name)}</span>
                            <ShareBar share={r.reach} culture={culture} />
                            <span className="text-right font-numeric text-muted-foreground">{formatWhole(r.retailers ?? 0, culture)}</span>
                            <SalesWithChange sales={r.sales} prior={r.prior} index={r.prior_index} culture={culture} unit={filters.unit} />
                        </li>
                    ))}
                    {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{w.filterNothing}</li>}
                </ul>
            </div>
        </div>
    );
}

/** A line of the figures of a place: the label with its note, the value and the change. */
function PlaceFigure({ label, note, value, tip, children }: { label: string; note: ReactNode; value: string; tip?: string; children?: ReactNode }) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_4.25rem] items-baseline gap-x-2.5 border-b border-border py-1.5 last:border-b-0" title={tip}>
            <dt className="flex flex-wrap items-baseline gap-x-1.5 text-200 leading-200 font-semibold text-foreground">{label}<span className={`font-normal ${NOTE}`}>{note}</span></dt>
            <dd className="text-right font-numeric text-300 leading-300 font-bold whitespace-nowrap text-emphasis-foreground">{value}</dd>
            <dd className="text-right text-100 leading-100">{children}</dd>
        </div>
    );
}

/** The side panel of a place: its agent and representative, the figures of the open team, the reach of the products and its retailers. */
function PlacePanel({ team, place, period, filters }: { team: Team; place: MapPlace; period: Period; filters: PageFilters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const year = new Date().getFullYear();
    const { rows } = useRows<PeopleOfPlace>(distributorsResponsible.peopleOfPlaceQuery(place.place), "h-4");
    const euro = amountOf(filters.unit, culture);
    return (
        <>
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-200 leading-200 text-muted-foreground">
                <span>{t.person.agent}: <span className="font-semibold text-foreground">{rows[0]?.agent ?? "–"}</span></span>
                <span>{t.person.fieldrep}: <span className="font-semibold text-foreground">{rows[0]?.fieldrep ?? "–"}</span></span>
            </p>
            <dl className="rounded-xl bg-muted/60 px-3 py-1">
                <PlaceFigure label={`${filters.unit === "packs" ? w.packs : w.kpiSales} ${year}`} note={t.ofTeam[team]} value={euro(place.sales)} />
                <PlaceFigure label={w.planToDate} note={t.ofTeam[team]} value={euro(place.plan)}>{place.sales !== null && place.plan !== null && <Percent value={place.plan_index} base={place.plan} />}</PlaceFigure>
                <PlaceFigure label={`${filters.unit === "packs" ? w.packs : w.kpiSales} ${year - 1}`} note={t.sameDays} value={euro(place.prior)}>{place.sales !== null && place.prior !== null && <Percent value={place.prior_index} base={place.prior} />}</PlaceFigure>
                <PlaceFigure label={w.distributorsPage.retailers} note={<>{t.bought} <WonLost won={place.retailers_new} lost={place.retailers_lost} /></>} value={formatWhole(place.retailers, culture)} tip={t.tipWonLost}>{place.retailers !== null && place.retailers_prior !== null && <Percent value={place.retailers_index} base={place.retailers_prior} />}</PlaceFigure>
            </dl>
            <Block title={t.reachTitle}><PlaceReach team={team} place={place.place} period={period} filters={filters} /></Block>
            <Block title={w.colRetailers}><PlaceRetailers team={team} place={place.place} period={period} filters={filters} /></Block>
        </>
    );
}

// ---------------------------------------------------------------------------------------------
// The product groups

/** The columns of numbers share one width: two on a phone, four from a tablet up, as the places. */
const GROUPS_GRID = "grid grid-cols-[minmax(0,1fr)_5.25rem_5.25rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full md:grid-cols-[minmax(0,1fr)_repeat(4,5.25rem)]";

type GroupKey = "name" | "sales" | "plan" | "prior" | "products";

/** A product chosen on By product group: its number for the queries and its short name for the page. */
type ChosenItem = { no: string; name: string };

/**
 * The products of an open group, in the columns of the groups, under the group's row, as the rows of Sales. A tap on a
 * product chooses it for the whole page; a second tap shows every product of the group again.
 */
function GroupProducts({ team, period, filters, chosen, group, sort, item, onItem }: { team: Team; period: Period; filters: PageFilters; chosen: string | null; group: string; sort: Sort<GroupKey>; item: string | null; onItem: (item: ChosenItem | null) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const { rows, instead } = useRows<GroupProduct>(distributorsResponsible.groupProductsQuery(team, period, filters, chosen, group), "h-24");
    if (instead) return <div className="px-2 pb-2">{instead}</div>;
    const names = shortItemNames(rows.map((r) => r.description ?? w.filterBlank));
    const euro = amountOf(filters.unit, culture);
    const max = Math.max(1, ...rows.flatMap((p) => [p.sales ?? 0, p.prior ?? 0, p.plan ?? 0]));
    const shown = ordered(rows.map((r, i) => ({ ...r, name: names[i] })), sort, (r, key) => (key === "name" ? r.name : key === "products" ? r.sales : r[key]), culture);
    return (
        <ul className="max-h-96 overflow-y-auto border-t border-border bg-muted/40" aria-label={group} tabIndex={0}>
            {shown.map((p) => {
                const isChosen = item === p.item_no;
                return (
                <li key={p.item_no} className="border-b border-border last:border-b-0">
                <button
                    type="button"
                    aria-pressed={isChosen}
                    onClick={() => onItem(isChosen ? null : { no: p.item_no, name: p.name })}
                    className={`pointer-coarse:min-h-11 ${GROUPS_GRID} w-full py-1.5 pr-2 pl-5 text-left text-100 leading-100 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isChosen ? "bg-signal/10 shadow-[inset_3px_0_0_var(--color-signal)]" : "hover:bg-hover"}`}
                >
                    <span className="grid min-w-0 gap-1">
                        <span className="line-clamp-2 font-semibold break-words text-foreground" title={p.description ?? undefined}>{p.name}</span>
                        <Bars f={p} max={max} withPlan />
                    </span>
                    <span className="text-right font-numeric font-semibold whitespace-nowrap text-foreground">{euro(p.sales)}</span>
                    <span className="grid text-right font-numeric whitespace-nowrap text-foreground">
                        {euro(p.plan)}
                        {p.sales !== null && p.plan !== null && <span className="text-[10px] leading-3"><Percent value={p.plan_index} base={p.plan} /></span>}
                    </span>
                    <span className="hidden text-right font-numeric whitespace-nowrap text-foreground md:grid">
                        {euro(p.prior)}
                        {p.sales !== null && p.prior !== null && <span className="text-[10px] leading-3"><Percent value={p.prior_index} base={p.prior} /></span>}
                    </span>
                    <span className="hidden md:block" />
                </button>
                </li>
                );
            })}
            {rows.length === 0 && <li className={`px-5 py-2 ${NOTE}`}>{w.distributorsPage.noSales}</li>}
        </ul>
    );
}

/**
 * By product group: the sales of each product group of the team, of every person or of the chosen one, with the
 * bars of the three, the amounts, the changes against the plan and last year, and the products sold, the largest first.
 * A tap on the head of a column orders the groups and the products of an open group by it, the highest first, a second
 * tap the other way round; the products by their sales under the head of the products. A tap on a group chooses it for
 * the whole page and opens its products under it, on the scale of their own, and a tap on one of them chooses the product;
 * a second tap shows every group, or every product of the group, again. The table itself keeps every group and product.
 */
function GroupsCard({ team, period, filters, chosen, open, onOpen, item, onItem }: { team: Team; period: Period; filters: PageFilters; chosen: string | null; open: string | null; onOpen: (group: string | null) => void; item: string | null; onItem: (item: ChosenItem | null) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const t = w.responsiblePage;
    const { rows, instead } = useRows<GroupSales>(distributorsResponsible.groupsQuery(team, period, filters, chosen), "h-48");
    const [sort, setSort] = useState<Sort<GroupKey>>({ key: "sales", descending: true });
    const euro = amountOf(filters.unit, culture);
    const year = new Date().getFullYear();
    const max = Math.max(1, ...rows.flatMap((g) => [g.sales ?? 0, g.prior ?? 0, g.plan ?? 0]));
    // The name from whichever column of the groups the row holds, so a row never loses its name
    const groupOf = (g: GroupSales) => g.agent_group ?? g.fieldrep_group ?? w.filterBlank;
    return (
        <section className={`${CARD} gap-3`} aria-label={t.groups}>
            <div>
                <h2 className={TITLE}>{t.groups}</h2>
                <p className={NOTE}>{chosen !== null ? <span className="font-semibold text-signal">{chosen}</span> : t.allTeam[team]} · {t.groupsNote}</p>
            </div>
            {instead ?? (rows.length === 0 ? <p className="text-200 leading-200 text-muted-foreground">{w.distributorsPage.noSales}</p> : (
                <div>
                    <div className={`${GROUPS_GRID} items-end border-b border-strong-border px-2 pb-2 ${HEAD}`}>
                        <SortHead id="name" label={t.group} sort={sort} onSort={setSort} />
                        <SortHead id="sales" label={String(year)} sort={sort} onSort={setSort} end><Dot series="this" /></SortHead>
                        <SortHead id="plan" label={w.plan} sort={sort} onSort={setSort} end><Dot series="plan" /></SortHead>
                        <SortHead id="prior" label={String(year - 1)} sort={sort} onSort={setSort} end className="hidden md:inline-flex"><Dot series="last" /></SortHead>
                        <SortHead id="products" label={w.tabItems} sort={sort} onSort={setSort} end className="hidden md:inline-flex" />
                    </div>
                    <ul>
                        {ordered(rows, sort, (g, key) => (key === "name" ? groupOf(g) : g[key]), culture).map((g) => {
                            const name = groupOf(g);
                            const isOpen = open === name;
                            return (
                            <li key={name} className="border-b border-border last:border-b-0">
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => onOpen(isOpen ? null : name)}
                                className={`pointer-coarse:min-h-11 ${GROUPS_GRID} w-full rounded-lg px-2 py-2 text-left text-200 leading-200 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isOpen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-hover"}`}
                            >
                                <span className="grid min-w-0 gap-1">
                                    <span className="flex items-start gap-1 font-semibold break-words text-foreground">
                                        <ChevronDown className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                                        {name}
                                    </span>
                                    <Bars f={g} max={max} withPlan />
                                </span>
                                <span className="text-right font-numeric font-semibold whitespace-nowrap text-foreground">{euro(g.sales)}</span>
                                <span className="grid text-right font-numeric whitespace-nowrap text-foreground">
                                    {euro(g.plan)}
                                    {g.sales !== null && g.plan !== null && <span className="text-[10px] leading-3"><Percent value={g.plan_index} base={g.plan} /></span>}
                                </span>
                                <span className="hidden text-right font-numeric whitespace-nowrap text-foreground md:grid">
                                    {euro(g.prior)}
                                    {g.sales !== null && g.prior !== null && <span className="text-[10px] leading-3"><Percent value={g.prior_index} base={g.prior} /></span>}
                                </span>
                                <span className="hidden text-right font-numeric text-foreground md:block">{formatWhole(g.products, culture)}</span>
                            </button>
                            {isOpen && <GroupProducts team={team} period={period} filters={filters} chosen={chosen} group={name} sort={sort} item={item} onItem={onItem} />}
                            </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/** Distributors → Responsible: the sales by sales agent or by field representative, where in the country they go, and how each stands against the plan and last year. */
export function ResponsiblePage() {
    const { culture } = useViewer();
    const t = words(culture).responsiblePage;
    const { period, filters, setPeriod } = useContoso();
    const [team, setTeam] = useState<Team>("agent");
    const [chosen, setChosen] = useState<string | null>(null);
    const [group, setGroup] = useState<string | null>(null);
    const [item, setItem] = useState<ChosenItem | null>(null);
    const [unit, setUnit] = useState<Unit>("value");
    const pageFilters: PageFilters = { ...filters, teamGroup: group, teamItem: item?.no ?? null, unit };
    const chooseGroup = (next: string | null) => {
        setGroup(next);
        setItem(null);
    };
    const [view, setView] = useState<MapView>("routes");
    const [openPlace, setOpenPlace] = useState<string | null>(null);
    const { rows: files } = useRows<DistributorFile>(distributorsOverview.filesQuery, "h-4");
    const days = files.flatMap((f) => toModelDate(f.latest) ?? []);
    const latest = days.length > 0 ? new Date(Math.max(...days.map((x) => x.getTime()))) : null;
    const monthly = files.filter((f) => f.monthly === 1).map((f) => f.distributor).join(", ");
    const { rows, instead } = useRows<PlaceSales>(distributorsResponsible.placesQuery(team, period, pageFilters), "h-96");
    const places: MapPlace[] = rows.map((p) => ({ ...p, person: p[team] ?? "" }));
    // The rows come with the largest sales first, so the first names are the main places of a person
    const mainPlaces = (person: string) => places.filter((p) => p.person === person && p.sales !== null).slice(0, 3).map((p) => p.place).join(", ");
    const panel = places.find((p) => p.place === openPlace);
    const columns = "grid gap-(--grid-gap) min-[87.5rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <div className="flex flex-wrap items-center gap-3">
                <PeriodBar period={period} onChange={setPeriod} />
                <Switch
                    label={t.team}
                    value={team}
                    onChange={(next) => {
                        setTeam(next);
                        setChosen(null);
                        chooseGroup(null);
                    }}
                    options={[{ id: "agent", label: t.teams.agent }, { id: "fieldrep", label: t.teams.fieldrep }]}
                />
                <Switch label={words(culture).itemsMeasure} value={unit} onChange={setUnit} options={[{ id: "value", label: words(culture).viewValues }, { id: "packs", label: words(culture).packs }]} />
                {chosen !== null && <ChosenPill label={t.person[team]} name={chosen} all={t.allTeam[team]} onClear={() => setChosen(null)} />}
                {group !== null && <ChosenPill label={t.group} name={group} all={t.allGroups} onClear={() => chooseGroup(null)} />}
                {item !== null && <ChosenPill label={words(culture).itemColumn} name={item.name} all={t.allProducts} onClear={() => setItem(null)} />}
            </div>
            <div className={columns}>
                <SalesBoard
                    key={team}
                    by={team}
                    period={period}
                    query={distributorsResponsible.peopleQuery(team, period, pageFilters)}
                    weeksQuery={distributorsResponsible.weeksQuery(team, pageFilters, chosen)}
                    w={{ title: t.sales[team], pick: t.pick[team], column: t.person[team], all: t.allTeam[team], tipSales: t.tipSales[team], tipPlan: t.tipPlan[team], blank: t.noPlace }}
                    chosen={chosen}
                    onChoose={setChosen}
                    note={(person) => ({ text: mainPlaces(person), color: colorOf(person) })}
                    late={latest}
                    monthly={monthly}
                    unit={unit}
                />
                <MapCard places={places} instead={instead} view={view} onView={setView} chosen={chosen} onOpen={setOpenPlace} unit={unit} />
            </div>
            <div className={columns}>
                <PlacesCard places={places} instead={instead} view={view} chosen={chosen} onOpen={setOpenPlace} unit={unit} />
                <GroupsCard key={team} team={team} period={period} filters={{ ...filters, unit }} chosen={chosen} open={group} onOpen={chooseGroup} item={item?.no ?? null} onItem={setItem} />
            </div>
            <SidePanel open={panel !== undefined} title={panel?.place ?? ""} subtitle={`${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`} onClose={() => setOpenPlace(null)}>
                {panel && <PlacePanel key={`${team} ${unit} ${panel.place}`} team={team} place={panel} period={period} filters={pageFilters} />}
            </SidePanel>
        </div>
    );
}
