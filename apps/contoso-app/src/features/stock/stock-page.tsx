import { useState, type ReactNode } from "react";
import { ChevronRight, Clock, Info } from "lucide-react";

import { CARD, HEAD, LIST_BOX, LIST_HEAD, matches, NOTE, ordered, ROW_BUTTON, TITLE, type Sort } from "@/features/distributors/shared";
import { SearchBox } from "@/features/distributors/sales-board";
import { SortHead } from "@/features/distributors/sort";
import { useRows } from "@/features/distributors/use-rows";
import { HowText } from "@/features/contoso/figure-panel";
import { Block, SidePanel } from "@/features/contoso/partners-page";
import { Figure } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatOneDecimal, formatShare, formatWhole, shortItemNames, splitItemName, toModelDate, words } from "@/lib/format";
import { stockOverview } from "@/queries";
import type { Place, PlaceItem, Status, StockRow, Totals } from "@/queries/stock/overview";
import type { Filters } from "@/queries/contoso/filters";

type StockWords = ReturnType<typeof words>["stockPage"];

/** Whole days between a count and today, for the age of a count. */
function daysSince(day: Date | null): number | null {
    if (!day) return null;
    const today = new Date();
    const start = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
    const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((end - start) / 86_400_000);
}

/** A product's name in bold and its variant and pack under it in grey, the full name on hover; a label, if any, after the name. */
function ItemName({ description, blank, label }: { description: string | null; blank: string; label?: ReactNode }) {
    const { name, variant } = splitItemName(description ?? blank);
    return (
        <span className="grid min-w-0 gap-0.5" title={description ?? undefined}>
            <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold text-foreground">{name}</span>
                {label}
            </span>
            {variant && <span className={`truncate ${NOTE}`}>{variant}</span>}
        </span>
    );
}

/** The model's status of a product as a written label: Running low in red, Overstocked in grey; nothing when neither. */
function StatusLabel({ status, s }: { status: Status | null; s: StockWords }) {
    if (status === null) return null;
    return <span className={`shrink-0 rounded-full px-2 py-0.5 text-100 leading-100 font-semibold ${status === "low" ? "bg-bad/10 text-bad" : "bg-muted text-muted-foreground"}`}>{s.tipStatus[status]}</span>;
}

/** A small grey label beside a name, such as "Sends no stock" or "not in the total". */
function Tag({ children }: { children: ReactNode }) {
    return <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-100 leading-100 font-semibold text-muted-foreground">{children}</span>;
}

/** A product with stock and no sales in 90 days: its days stand as a dash. */
const noSale = (r: StockRow) => (r.total ?? 0) > 0 && (!r.pace || r.pace <= 0);

// ---------------------------------------------------------------------------------------------
// The figures

/** Stock total, Central Store, At the distributors and Production store, today whatever the period. */
function Figures({ filters }: { filters: Filters }) {
    const { culture } = useViewer();
    const s = words(culture).stockPage;
    const { rows, instead } = useRows<Totals>(stockOverview.totalsQuery(filters), "h-28");
    if (instead) return instead;
    const t = rows[0];
    const whole = (v: number | null | undefined) => formatWhole(v ?? null, culture);
    const days = (v: number | null | undefined) => `${whole(v)} ${s.daysWord}`;
    const counted = toModelDate(t?.count_date);
    return (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label={s.total} value={whole(t?.total_packs)} note={`${days(t?.total_cover)} · ${formatOneDecimal(t?.pace ?? null, culture)} ${s.perDay}`} tip={s.tipTotal}>
                <span className="text-muted-foreground">{s.units}</span>
            </Figure>
            <Figure label={s.central} value={whole(t?.central_packs)} note={`${days(t?.central_cover)} · ${formatEuro(t?.central_value ?? null, culture)}`} tip={s.tipCentral}>
                <span className="text-muted-foreground">{s.units}</span>
            </Figure>
            <Figure label={s.distributors} value={whole(t?.distributor_packs)} note={`${days(t?.distributor_cover)} · ${counted ? `${s.counted} ${formatDate(counted, culture)}` : s.noCountYet}`} tip={s.tipDistributors} end>
                <span className="text-muted-foreground">{s.units}</span>
            </Figure>
            <Figure label={s.production} value={whole(t?.production_packs)} note={`${formatEuro(t?.production_value ?? null, culture)} · ${s.outsideTotal}`} tip={s.tipProduction} end>
                <span className="text-muted-foreground">{s.units}</span>
            </Figure>
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// The places

const PLACES_GRID = "grid grid-cols-[minmax(0,1fr)_5rem_3.5rem_4.5rem] items-center gap-x-3 max-sm:grid-cols-3 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";

/** The shades of this year's colour for the places in the bar, the central store darkest; a sixth place and on take the last. */
const SHADES = ["bg-this-year", "bg-this-year/75", "bg-this-year/55", "bg-this-year/40", "bg-this-year/25"];
const shadeOf = (index: number) => SHADES[Math.min(index, SHADES.length - 1)];

/** The central store is the place of `stock_place` without a supply group. */
const isCentral = (r: Place) => r.supply_group === null;

/** The places with stock, each with its share of the total and its shade, in the order of `stock_place`. */
function withShares(rows: Place[]) {
    const total = rows.reduce((sum, r) => sum + Math.max(0, r.packs ?? 0), 0);
    let counted = 0;
    return {
        total,
        places: rows.map((r) => ({
            row: r,
            share: total > 0 && r.packs !== null ? Math.max(0, r.packs) / total : null,
            shade: r.packs === null ? null : shadeOf(counted++),
        })),
    };
}

type Shared = ReturnType<typeof withShares>["places"][number];

/** One bar of the whole stock, split by place, each part in the shade of its row, with the share of the central store and of the distributors above it. */
function PlacesBar({ places, s }: { places: Shared[]; s: StockWords }) {
    const { culture } = useViewer();
    const central = places.filter((p) => isCentral(p.row)).reduce((sum, p) => sum + (p.share ?? 0), 0);
    const others = places.some((p) => !isCentral(p.row) && p.share !== null);
    return (
        <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-200 leading-200">
                <span><span className="font-semibold text-foreground">{s.central}</span> <span className="font-numeric text-muted-foreground">{formatShare(central, culture)}</span></span>
                {others && <span className="text-right"><span className="font-semibold text-foreground">{s.distributors}</span> <span className="font-numeric text-muted-foreground">{formatShare(1 - central, culture)}</span></span>}
            </div>
            <div className="flex h-5 gap-0.5 overflow-hidden rounded-md bg-muted" aria-hidden="true">
                {places.filter((p) => p.share && p.shade).map((p) => (
                    <span key={p.row.sort} className={`h-full ${p.shade}`} style={{ width: `${(p.share ?? 0) * 100}%` }} title={`${p.row.place} · ${formatShare(p.share, culture)}`} />
                ))}
            </div>
        </div>
    );
}

/** The cells of a row of a place: the name with its swatch and share, the day of its latest count under it, then the units, the days and the sales per day. */
function PlaceCells({ place, s, indent }: { place: Shared; s: StockWords; indent: boolean }) {
    const { culture } = useViewer();
    const whole = (v: number | null) => formatWhole(v, culture);
    const { row: r, share, shade } = place;
    const counted = toModelDate(r.count_date);
    return (
        <>
            <span className={`grid min-w-0 gap-0.5 ${indent ? "pl-4" : ""}`}>
                <span className="flex min-w-0 items-center gap-2">
                    <span className={`size-2.5 shrink-0 rounded-sm ${shade ?? ""}`} aria-hidden="true" />
                    <span className={`truncate text-foreground ${indent ? "" : "font-semibold"}`}>{r.place}</span>
                    {share !== null && <span className="shrink-0 cursor-help font-numeric text-100 leading-100 text-muted-foreground" title={s.tipShare}>{formatShare(share, culture)}</span>}
                </span>
                {counted && (
                    <span className={`flex items-center gap-1 pl-4.5 ${NOTE}`} title={s.countAge(formatDate(counted, culture), whole(daysSince(counted)))}>
                        <Clock className="size-3 shrink-0" aria-hidden="true" />
                        {s.countShort(formatDate(counted, culture), whole(daysSince(counted)))}
                    </span>
                )}
            </span>
            <span className={`text-right font-numeric text-foreground ${indent ? "" : "font-semibold"}`}>{whole(r.packs)}</span>
            <span className="text-right font-numeric text-foreground">{whole(r.cover)}</span>
            <span className="text-right font-numeric text-muted-foreground">{formatOneDecimal(r.pace, culture)}</span>
        </>
    );
}

/**
 * The places of the stock: the labelled bar of the whole, then the central store, the row of all the distributors from
 * `group`, and each supply group with stock under it. A supply group that sends no count stays out of the rows: `NoCount`
 * names it at the bottom. With `onOpen`, a tap on a place opens its products.
 */
function PlaceRows({ rows, group, s, onOpen }: { rows: Place[]; group: Totals | undefined; s: StockWords; onOpen?: (place: Place) => void }) {
    const { culture } = useViewer();
    const whole = (v: number | null | undefined) => formatWhole(v ?? null, culture);
    const { places } = withShares(rows);
    const counted = places.filter((p) => p.row.packs !== null);
    const row = (p: Shared, indent: boolean) => (
        <li key={p.row.sort} className="border-b border-border last:border-b-0">
            {onOpen ? (
                <button type="button" aria-haspopup="dialog" onClick={() => onOpen(p.row)} className={`pointer-coarse:min-h-11 ${PLACES_GRID} ${ROW_BUTTON} py-2 text-200 leading-200`}><PlaceCells place={p} s={s} indent={indent} /></button>
            ) : (
                <div className={`${PLACES_GRID} px-2 py-2 text-200 leading-200`}><PlaceCells place={p} s={s} indent={indent} /></div>
            )}
        </li>
    );
    return (
        <div className="grid gap-3">
            <PlacesBar places={places} s={s} />
            <div>
                <div className={`${PLACES_GRID} border-b border-strong-border px-2 pb-2 ${HEAD}`}>
                    <span>{s.place}</span>
                    <span className="text-right">{s.quantity}</span>
                    <span className="cursor-help text-right" title={s.tipCover}>{s.days}</span>
                    <span className="cursor-help text-right" title={s.tipPace}>{s.pace}</span>
                </div>
                <ul>
                    {counted.filter((p) => isCentral(p.row)).map((p) => row(p, false))}
                    {group && counted.some((p) => !isCentral(p.row)) && (
                        <li className={`${PLACES_GRID} mt-1 rounded-lg bg-muted/60 px-2 py-2 text-200 leading-200`} title={s.tipDistributors}>
                            <span className="truncate font-semibold text-foreground">{s.distributors}</span>
                            <span className="text-right font-numeric font-semibold text-foreground">{whole(group.distributor_packs)}</span>
                            <span className="text-right font-numeric text-foreground">{whole(group.distributor_cover)}</span>
                            <span className="text-right font-numeric text-muted-foreground">{formatOneDecimal(group.pace, culture)}</span>
                        </li>
                    )}
                    {counted.filter((p) => !isCentral(p.row)).map((p) => row(p, true))}
                </ul>
            </div>
        </div>
    );
}

/** At the bottom: each supply group that sends no count, with its sales per day. */
function NoCount({ rows, s }: { rows: Place[]; s: StockWords }) {
    const { culture } = useViewer();
    const missing = rows.filter((r) => r.packs === null);
    if (missing.length === 0) return null;
    return (
        <ul className="grid gap-1">
            {missing.map((r) => (
                <li key={r.sort} className={`flex items-center gap-1.5 ${NOTE}`}>
                    <Info className="size-3.5 shrink-0" aria-hidden="true" />
                    {s.noCountNote(r.place ?? "", formatOneDecimal(r.pace, culture))}
                </li>
            ))}
        </ul>
    );
}

/** The products of a place in a short box that scrolls, under a search: each with its units and, where the place has them, its days. */
function ItemList({ rows, s, days }: { rows: PlaceItem[]; s: StockWords; days: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [search, setSearch] = useState("");
    const shown = rows.filter((r) => matches(r.description, search));
    const grid = `grid ${days ? "grid-cols-[minmax(0,1fr)_5rem_3.5rem]" : "grid-cols-[minmax(0,1fr)_5rem]"} items-center gap-x-3`;
    if (rows.length === 0) return <p className={NOTE}>{s.noPlaceItems}</p>;
    return (
        <div className="grid gap-2.5">
            <SearchBox label={s.search} value={search} onChange={setSearch} />
            <div className={LIST_BOX} tabIndex={0}>
                <div className={`${grid} ${LIST_HEAD}`}>
                    <span>{`${s.item} (${formatWhole(shown.length, culture)})`}</span>
                    <span className="text-right">{s.quantity}</span>
                    {days && <span className="cursor-help text-right" title={s.tipCover}>{s.days}</span>}
                </div>
                <ul>
                    {shown.map((r) => (
                        <li key={r.item_no} className={`${grid} border-b border-border px-3 py-1.5 text-200 leading-200 last:border-b-0`}>
                            <span className="truncate text-foreground" title={r.description ?? undefined}>{r.description ?? w.filterBlank}</span>
                            <span className="text-right font-numeric font-semibold text-foreground">{formatWhole(r.packs, culture)}</span>
                            {days && <span className="text-right font-numeric text-muted-foreground">{formatWhole(r.cover, culture)}</span>}
                        </li>
                    ))}
                    {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{s.noRows}</li>}
                </ul>
            </div>
        </div>
    );
}

/** The products of one place of `stock_place`, in the side panel of the place; the query runs only while the panel is open. */
function PlaceItems({ place, filters, s }: { place: Place; filters: Filters; s: StockWords }) {
    const { rows, instead } = useRows<PlaceItem>(stockOverview.placeItemsQuery(filters, place.sort), "h-48");
    return instead ?? <ItemList rows={rows} s={s} days />;
}

type OpenPlace = { kind: "place"; place: Place } | { kind: "production" };

/**
 * Where the stock is: the total large with its days of cover, the labelled bar, the places with the distributors grouped,
 * the production stores apart, outside the total, and at the bottom the groups that send no count. A tap on a place, or on
 * the production stores, opens its products in the side panel.
 */
function PlacesCard({ filters, items }: { filters: Filters; items: StockRow[] }) {
    const { culture } = useViewer();
    const w = words(culture);
    const s = w.stockPage;
    const { rows, instead } = useRows<Place>(stockOverview.placesQuery(filters), "h-64");
    const totals = useRows<Totals>(stockOverview.totalsQuery(filters), "h-10");
    const t = totals.rows[0];
    const [open, setOpen] = useState<OpenPlace | null>(null);
    const whole = (v: number | null | undefined) => formatWhole(v ?? null, culture);
    const total = withShares(rows).total;
    const inProduction: PlaceItem[] = items
        .filter((r) => (r.production ?? 0) > 0)
        .sort((a, b) => (b.production ?? 0) - (a.production ?? 0))
        .map((r) => ({ item_no: r.item_no, description: r.description, packs: r.production, cover: null }));
    const place = open?.kind === "place" ? open.place : null;
    return (
        <section className={`${CARD} gap-3`} aria-label={s.where}>
            <div>
                <h2 className={TITLE}>{s.where}</h2>
                <p className={NOTE}>{s.whereNote}</p>
            </div>
            {t && (
                <p className="flex flex-wrap items-baseline gap-x-2" title={s.tipTotal}>
                    <span className="font-numeric text-500 leading-500 font-bold tracking-tight text-emphasis-foreground">{whole(t.total_packs)}</span>
                    <span className="text-200 leading-200 text-muted-foreground">{s.units} · {s.coverOf(whole(t.total_cover))}</span>
                </p>
            )}
            {instead ?? <PlaceRows rows={rows} group={t} s={s} onOpen={(p) => setOpen({ kind: "place", place: p })} />}
            {t && (
                <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setOpen({ kind: "production" })}
                    title={s.tipProduction}
                    className={`pointer-coarse:min-h-11 ${PLACES_GRID} ${ROW_BUTTON} border border-dashed border-strong-border py-2 text-200 leading-200 text-muted-foreground`}
                >
                    <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold">{s.production}</span>
                        <Tag>{s.outsideTotal}</Tag>
                    </span>
                    <span className="text-right font-numeric font-semibold">{whole(t.production_packs)}</span>
                    <span />
                    <ChevronRight className="size-4 justify-self-end" aria-hidden="true" />
                </button>
            )}
            {!instead && <NoCount rows={rows} s={s} />}
            <SidePanel open={open !== null} title={place?.place ?? s.production} subtitle={s.todayNote} onClose={() => setOpen(null)}>
                {place && (
                    <>
                        <div className="grid grid-cols-3 gap-2.5">
                            <Figure label={s.quantity} value={whole(place.packs)} note={total > 0 && place.packs !== null ? formatShare(Math.max(0, place.packs) / total, culture) : s.units} />
                            <Figure label={s.days} value={whole(place.cover)} note={s.daysWord} />
                            <Figure label={s.pace} value={formatOneDecimal(place.pace, culture)} note={s.perDay} end />
                        </div>
                        <Block title={s.table}><PlaceItems place={place} filters={filters} s={s} /></Block>
                        <Block title={w.figureHow}><HowText text={s.howStock} /></Block>
                    </>
                )}
                {open?.kind === "production" && (
                    <>
                        <Figure label={s.quantity} value={whole(t?.production_packs)} note={`${formatEuro(t?.production_value ?? null, culture)} · ${s.outsideTotal}`}>
                            <span className="text-muted-foreground">{s.units}</span>
                        </Figure>
                        <p className={NOTE}>{s.tipProduction}</p>
                        <Block title={s.table}><ItemList rows={inProduction} s={s} days={false} /></Block>
                    </>
                )}
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The watch lists

type Watch = "low" | "over";

const WATCH_GRID = "grid grid-cols-[minmax(0,1fr)_4.5rem_4rem_5.5rem] items-center gap-x-3 max-sm:grid-cols-3 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full";

/** A tile of Watch: the count and the name on one line; the chosen tile is outlined and its list stands below. */
function WatchTile({ label, tip, count, chosen, bad, onChoose }: { label: string; tip: string; count: number; chosen: boolean; bad: boolean; onChoose: () => void }) {
    const { culture } = useViewer();
    return (
        <button
            type="button"
            aria-pressed={chosen}
            onClick={onChoose}
            title={tip}
            className={`pointer-coarse:min-h-11 flex flex-1 items-baseline gap-2 rounded-xl px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${chosen ? "bg-muted ring-2 ring-this-year" : "bg-muted/60 hover:bg-muted"}`}
        >
            <span className={`font-numeric text-400 leading-400 font-bold ${bad && count > 0 ? "text-bad" : "text-emphasis-foreground"}`}>{formatWhole(count, culture)}</span>
            <span className="text-200 leading-200 font-semibold text-foreground">{label}</span>
        </button>
    );
}

/**
 * Watch: two tiles with the count of the products the model marks as running low and as overstocked, Overstocked chosen
 * when the page opens; under the chosen tile all its products in a box that scrolls under its head, the largest Central value first or the
 * fewest days first, each with its name in bold and its variant under it. A tap on a product opens its side panel.
 */
function WatchCard({ rows, instead, onOpen }: { rows: StockRow[]; instead: ReactNode; onOpen: (row: StockRow) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const s = w.stockPage;
    const whole = (v: number | null) => formatWhole(v, culture);
    const low = rows.filter((r) => r.status === "low").sort((a, b) => (a.cover ?? 0) - (b.cover ?? 0));
    const over = rows.filter((r) => r.status === "over").sort((a, b) => (b.central_value ?? 0) - (a.central_value ?? 0));
    const [watch, setWatch] = useState<Watch>("over");
    const list = watch === "low" ? low : over;
    const head = watch === "low"
        ? [s.days, s.pace, s.productionColumn]
        : [s.quantity, s.days, s.centralValueColumn];
    return (
        <section className={`${CARD} gap-3`} aria-label={s.watch}>
            <div>
                <h2 className={TITLE}>{s.watch}</h2>
                <p className={NOTE}>{s.watchNote}</p>
            </div>
            {instead ?? (
                <>
                    <div className="flex gap-2.5" role="group" aria-label={s.watch}>
                        <WatchTile label={s.low} tip={s.tipLow} count={low.length} chosen={watch === "low"} bad onChoose={() => setWatch("low")} />
                        <WatchTile label={s.over} tip={s.tipOver} count={over.length} chosen={watch === "over"} bad={false} onChoose={() => setWatch("over")} />
                    </div>
                    {list.length === 0 ? (
                        <p className="px-2 text-200 leading-200 text-muted-foreground">{watch === "low" ? s.noLow : s.noOver}</p>
                    ) : (
                        <div className="max-h-[21rem] overflow-y-auto overscroll-contain rounded-xl border border-border" tabIndex={0} aria-label={watch === "low" ? s.low : s.over}>
                            <div className={`${WATCH_GRID} sticky top-0 z-10 border-b border-strong-border bg-card px-3 py-2 ${HEAD}`}>
                                <span>{`${s.item} (${whole(list.length)})`}</span>
                                {head.map((h) => <span key={h} className="truncate text-right">{h}</span>)}
                            </div>
                            <ul className="px-1">
                                {list.map((r) => (
                                    <li key={r.item_no} className="border-b border-border last:border-b-0">
                                        <button type="button" aria-haspopup="dialog" onClick={() => onOpen(r)} className={`pointer-coarse:min-h-11 ${WATCH_GRID} ${ROW_BUTTON} py-2 text-200 leading-200`}>
                                            <ItemName description={r.description} blank={w.filterBlank} />
                                            {watch === "low" ? (
                                                <>
                                                    <DaysPill row={r} culture={culture} />
                                                    <span className="text-right font-numeric text-foreground">{formatOneDecimal(r.pace, culture)}</span>
                                                    <span className="text-right font-numeric text-muted-foreground">{(r.production ?? 0) > 0 ? whole(r.production) : "–"}</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span className="text-right font-numeric text-foreground">{whole(r.total)}</span>
                                                    <DaysPill row={r} culture={culture} />
                                                    <span className="text-right font-numeric font-semibold text-foreground">{formatEuro(r.central_value, culture)}</span>
                                                </>
                                            )}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The table of the products

type Column = "name" | "total" | "central_value" | "pace" | "cover" | "production";
type Show = "all" | "noSale";

/**
 * Every column of numbers has the same width. On a phone the table keeps the stock and the days under the name; from a tablet up it shows
 * all five; beside the chart from a laptop up the stock, the value and the days, and all five again from 1700px wide.
 */
const TABLE_GRID = "grid items-center gap-x-3 grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_repeat(5,5.5rem)] lg:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)] min-[1700px]:grid-cols-[minmax(0,1fr)_repeat(5,5.5rem)]";
/** A column from a tablet up, beside the chart. */
const FROM_TABLET = "hidden sm:block";
/** A column on a tablet and from 1700px wide, not beside the chart on a laptop. */
const WIDE = "hidden sm:block lg:hidden min-[1700px]:block";

function value(row: StockRow, key: Column): string | number | null {
    return key === "name" ? row.description : row[key];
}

const shows = (r: StockRow, show: Show) => show === "all" || noSale(r);

/** The total of a product with a thin bar under it: dark the central store, light the distributors. */
function StockCell({ row, culture }: { row: StockRow; culture: string }) {
    const central = Math.max(0, row.central ?? 0);
    const distributors = Math.max(0, row.distributors ?? 0);
    const sum = central + distributors;
    return (
        <span className="grid gap-1">
            <span className="text-right font-numeric font-semibold text-foreground">{formatWhole(row.total, culture)}</span>
            <span className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted" aria-hidden="true">
                {sum > 0 && <span className="h-full bg-this-year" style={{ width: `${(central / sum) * 100}%` }} />}
                {sum > 0 && <span className="h-full bg-this-year/35" style={{ width: `${(distributors / sum) * 100}%` }} />}
            </span>
        </span>
    );
}

/** The days of a product as a pill, in Watch: red when the model marks it running low, a dash with no sales in 90 days. */
function DaysPill({ row, culture }: { row: StockRow; culture: string }) {
    if (noSale(row)) return <span className="text-right text-muted-foreground" title={words(culture).stockPage.noSale}>–</span>;
    return (
        <span className="flex justify-end">
            <span className={`rounded-full px-2 py-0.5 font-numeric text-100 leading-100 font-semibold ${row.status === "low" ? "bg-bad/10 text-bad" : "bg-muted text-foreground"}`}>{formatWhole(row.cover, culture)}</span>
        </span>
    );
}

/** The stock of one product by place, in the side panel, with the row of all the distributors. */
function ItemPlaces({ itemNo, filters }: { itemNo: string; filters: Filters }) {
    const { culture } = useViewer();
    const s = words(culture).stockPage;
    const { rows, instead } = useRows<Place>(stockOverview.placesQuery(filters, itemNo), "h-48");
    const totals = useRows<Totals>(stockOverview.totalsQuery(filters, itemNo), "h-10");
    return instead ?? (
        <div className="grid gap-3">
            <PlaceRows rows={rows} group={totals.rows[0]} s={s} />
            <NoCount rows={rows} s={s} />
        </div>
    );
}

/** The side panel of a product: the total, the days and the quantity in production, its stock by place and how it is counted. */
function ProductPanel({ row, filters, onClose }: { row: StockRow | null; filters: Filters; onClose: () => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const s = w.stockPage;
    const whole = (v: number | null) => formatWhole(v, culture);
    return (
        <SidePanel open={row !== null} title={row?.description ?? s.table} subtitle={s.todayNote} onClose={onClose}>
            {row && (
                <>
                    <div className="grid grid-cols-3 gap-2.5">
                        <Figure label={s.totalColumn} value={whole(row.total)} note={formatEuro(row.central_value, culture)} />
                        <Figure label={s.days} value={noSale(row) ? "–" : whole(row.cover)} note={noSale(row) ? s.noSale : `${formatOneDecimal(row.pace, culture)} ${s.perDay}`} />
                        <Figure label={s.productionColumn} value={whole(row.production)} note={s.outsideTotal} end />
                    </div>
                    <Block title={s.byPlace}>
                        <ItemPlaces itemNo={row.item_no} filters={filters} />
                    </Block>
                    <Block title={w.figureHow}><HowText text={s.howStock} /></Block>
                </>
            )}
        </SidePanel>
    );
}

/**
 * Stock by product: a search, the chips All and No sales with their counts and the products in a box about eight
 * rows tall that scrolls under its head, each with its name in bold, its variant under it and the model's status as a
 * label; every head sorts; a tap opens the product's side panel.
 */
function ItemsCard({ rows, shown, instead, show, onShow, search, onSearch, sort, onSort, onOpen }: {
    rows: StockRow[]; shown: StockRow[]; instead: ReactNode; show: Show; onShow: (show: Show) => void; search: string; onSearch: (search: string) => void;
    sort: Sort<Column>; onSort: (sort: Sort<Column>) => void; onOpen: (row: StockRow) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const s = w.stockPage;
    const whole = (v: number | null) => formatWhole(v, culture);
    const head = (id: Column, label: string, at: string | undefined, tip?: string) => (
        <span className={at}>
            <SortHead id={id} label={label} sort={sort} onSort={onSort} end className="flex w-full" tip={tip} />
        </span>
    );

    return (
        <section className={`${CARD} gap-3`} aria-label={s.table}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{s.table}</h2>
                    <p className={NOTE}>{s.tableNote}</p>
                </div>
                <div className="w-full sm:w-56">
                    <SearchBox label={s.search} value={search} onChange={onSearch} />
                </div>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={s.table}>
                {(["all", "noSale"] as const).map((key) => (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={show === key}
                        onClick={() => onShow(key)}
                        className={`pointer-coarse:min-h-11 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-200 leading-200 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring ${show === key ? "border-transparent bg-accent text-emphasis-foreground" : "border-strong-border text-muted-foreground hover:bg-hover hover:text-foreground"}`}
                    >
                        {s.show[key]}
                        {!instead && <span className="font-numeric font-normal">{whole(rows.filter((r) => shows(r, key)).length)}</span>}
                    </button>
                ))}
            </div>
            {instead ?? (
                <div className="max-h-[23rem] overflow-y-auto overscroll-contain rounded-xl border border-border" tabIndex={0} aria-label={s.tableBox}>
                    <div className={`${TABLE_GRID} sticky top-0 z-10 border-b border-strong-border bg-card px-3 py-2 ${HEAD}`}>
                        <SortHead id="name" label={`${s.item} (${whole(shown.length)})`} sort={sort} onSort={onSort} className="flex" />
                        {head("total", s.stockColumn, undefined, s.tipSplit)}
                        {head("central_value", s.valueColumn, FROM_TABLET, s.tipValue)}
                        {head("pace", s.pace, WIDE, s.tipPace)}
                        {head("cover", s.days, undefined, s.tipCover)}
                        {head("production", s.productionColumn, WIDE, s.tipProduction)}
                    </div>
                    <ul className="px-1">
                        {shown.map((r) => (
                            <li key={r.item_no} className="border-b border-border last:border-b-0">
                                <button type="button" aria-haspopup="dialog" onClick={() => onOpen(r)} className={`pointer-coarse:min-h-11 ${TABLE_GRID} ${ROW_BUTTON} py-2 text-200 leading-200`}>
                                    <ItemName description={r.description} blank={w.filterBlank} label={<StatusLabel status={r.status} s={s} />} />
                                    <StockCell row={r} culture={culture} />
                                    <span className={`${FROM_TABLET} text-right font-numeric text-foreground`}>{formatEuro(r.central_value, culture)}</span>
                                    <span className={`${WIDE} text-right font-numeric text-muted-foreground`}>{formatOneDecimal(r.pace, culture)}</span>
                                    <span className={`text-right font-numeric ${r.status === "low" ? "font-bold text-bad" : "text-foreground"}`} title={noSale(r) ? s.noSale : undefined}>{noSale(r) ? "–" : whole(r.cover)}</span>
                                    <span className={`${WIDE} text-right font-numeric text-muted-foreground`}>{(r.production ?? 0) > 0 ? whole(r.production) : "–"}</span>
                                </button>
                            </li>
                        ))}
                        {shown.length === 0 && <li className={`px-2 py-3 ${NOTE}`}>{s.noRows}</li>}
                    </ul>
                </div>
            )}
        </section>
    );
}

/** How many products the chart of the value shows. */
const VALUE_TOP = 10;

/**
 * Where the value is: the value of the whole Central store, then the ten products of the table, as its chip and its search leave
 * them, with the largest value in the central store, as bars on one scale; a tap opens the product's side panel.
 */
function ValueCard({ shown, instead, show, onOpen, filters }: { shown: StockRow[]; instead: ReactNode; show: Show; onOpen: (row: StockRow) => void; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const s = w.stockPage;
    const totals = useRows<Totals>(stockOverview.totalsQuery(filters), "h-10");
    const top = shown.filter((r) => (r.central_value ?? 0) > 0).sort((a, b) => (b.central_value ?? 0) - (a.central_value ?? 0)).slice(0, VALUE_TOP);
    const max = top[0]?.central_value ?? 0;
    const names = shortItemNames(top.map((r) => r.description ?? w.filterBlank));
    return (
        <section className={`${CARD} gap-3`} aria-label={s.valueTitle}>
            <div>
                <h2 className={TITLE}>{s.valueTitle}</h2>
                <p className={NOTE}>{s.valueNote(s.show[show])}</p>
            </div>
            {totals.rows[0] && (
                <p className="flex flex-wrap items-baseline gap-x-2" title={s.tipValue}>
                    <span className="font-numeric text-300 leading-300 font-bold text-emphasis-foreground">{formatEuro(totals.rows[0].central_value, culture)}</span>
                    <span className="text-200 leading-200 text-muted-foreground">{s.valueTotal}</span>
                </p>
            )}
            {instead ?? (top.length === 0 ? (
                <p className="text-200 leading-200 text-muted-foreground">{s.noValue}</p>
            ) : (
                <ol className="grid">
                    {top.map((r, i) => {
                        const { name, variant } = splitItemName(names[i]);
                        return (
                        <li key={r.item_no}>
                            <button type="button" aria-haspopup="dialog" onClick={() => onOpen(r)} className={`pointer-coarse:min-h-11 grid gap-1 ${ROW_BUTTON} py-1`}>
                                <span className="flex min-w-0 items-baseline justify-between gap-3 text-100 leading-100">
                                    <span className="truncate" title={r.description ?? undefined}><span className="font-semibold text-foreground">{name}</span> <span className="text-muted-foreground">{variant}</span></span>
                                    <span className="shrink-0 font-numeric text-foreground">{formatEuro(r.central_value, culture)}</span>
                                </span>
                                <span className="block h-1.5 rounded-full bg-muted" aria-hidden="true">
                                    <span className={`block h-full rounded-full ${r.status === "low" ? "bg-bad" : "bg-this-year"}`} style={{ width: `${max > 0 ? ((r.central_value ?? 0) / max) * 100 : 0}%` }} />
                                </span>
                            </button>
                        </li>
                        );
                    })}
                </ol>
            ))}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Stock → Overview: where the stock is today and how long it lasts, whatever the period. The four figures, the places,
 * the products the model marks as running low or overstocked, the stock of every product and where its value sits. The
 * filters on the items apply.
 */
export function StockPage() {
    const { culture } = useViewer();
    const { filters } = useContoso();
    const { rows, instead } = useRows<StockRow>(stockOverview.itemsQuery(filters), "h-72");
    const [open, setOpen] = useState<StockRow | null>(null);
    const [show, setShow] = useState<Show>("all");
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort<Column>>({ key: "total", descending: true });
    const shown = ordered(rows.filter((r) => shows(r, show) && matches(r.description, search)), sort, value, culture);
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <Figures filters={filters} />
            <div className="grid gap-(--grid-gap) lg:grid-cols-2">
                <PlacesCard filters={filters} items={rows} />
                <WatchCard rows={rows} instead={instead} onOpen={setOpen} />
            </div>
            <div className="grid gap-(--grid-gap) lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <ItemsCard rows={rows} shown={shown} instead={instead} show={show} onShow={setShow} search={search} onSearch={setSearch} sort={sort} onSort={setSort} onOpen={setOpen} />
                <ValueCard shown={shown} instead={instead} show={show} onOpen={setOpen} filters={filters} />
            </div>
            <ProductPanel row={open} filters={filters} onClose={() => setOpen(null)} />
        </div>
    );
}
