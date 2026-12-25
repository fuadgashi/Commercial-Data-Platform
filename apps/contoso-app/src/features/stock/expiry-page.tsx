import { useState, type ComponentType, type ReactNode } from "react";
import { Calendar, CalendarCheck, CalendarClock, CalendarX2 } from "lucide-react";

import { CARD, HEAD, matches, NOTE, ordered, ROW_BUTTON, TITLE, type Sort } from "@/features/distributors/shared";
import { ChosenPill, SearchBox } from "@/features/distributors/sales-board";
import { SortHead } from "@/features/distributors/sort";
import { useRows } from "@/features/distributors/use-rows";
import { HowText } from "@/features/contoso/figure-panel";
import { Tile } from "@/features/contoso/parts";
import { Block, SidePanel } from "@/features/contoso/partners-page";
import { Figure } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatShare, formatWhole, splitItemName, toModelDate, words } from "@/lib/format";
import { stockExpiry } from "@/queries";
import type { Band, ExpiryStatus, Lot, StoreBand } from "@/queries/stock/expiry";

/** The expiry groups of the cards, by their number in `expiry_band`; a lot without a date is in the table only. */
const CARDS = [1, 2, 3, 4] as const;
type Card = (typeof CARDS)[number];

const BAND_ICON: Record<Card, ComponentType<{ className?: string }>> = {
    1: ({ className }) => <CalendarX2 className={`${className} text-bad`} aria-hidden="true" />,
    2: ({ className }) => <CalendarClock className={`${className} text-plan`} aria-hidden="true" />,
    3: ({ className }) => <Calendar className={className} aria-hidden="true" />,
    4: ({ className }) => <CalendarCheck className={className} aria-hidden="true" />,
};

/** The colour of a group in the bar of a store: the status of the model, else a shade of this year's colour. */
const partColor = (r: StoreBand) => (r.status === "bad" ? "bg-bad" : r.status === "neutral" ? "bg-plan" : r.expiry_band_no === 3 ? "bg-this-year/45" : r.expiry_band_no === 4 ? "bg-this-year" : "bg-ghost");

/** The date of a lot: red when it is expired, with an orange dot when it is in the next group; a dash without a date. */
function ExpiryDate({ date, status }: { date: string | null; status: ExpiryStatus | null }) {
    const { culture } = useViewer();
    return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap font-numeric ${status === "bad" ? "font-semibold text-bad" : "text-foreground"}`}>
            {status === "neutral" && <span className="size-2 shrink-0 rounded-full bg-plan" aria-hidden="true" />}
            {formatDate(toModelDate(date), culture, true)}
        </span>
    );
}

/** The four cards: the quantity and the value of each expiry group; a tap shows only its lots, a second tap all of them. */
function Cards({ rows, chosen, onChoose }: { rows: Band[]; chosen: Card | null; onChoose: (card: Card | null) => void }) {
    const { culture } = useViewer();
    const e = words(culture).expiryPage;
    return (
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4" role="group" aria-label={e.cards}>
            {CARDS.map((card) => {
                const r = rows.find((row) => row.expiry_band_no === card);
                return (
                    <Tile
                        key={card}
                        icon={BAND_ICON[card]}
                        title={e.bands[card]}
                        value={formatWhole(r?.packs ?? 0, culture)}
                        full={`${formatWhole(r?.packs ?? 0, culture)} ${e.units}`}
                        changes={[]}
                        detail={`${e.units} · ${formatEuro(r?.value ?? 0, culture)}`}
                        pressed={chosen === card}
                        onClick={() => onChoose(chosen === card ? null : card)}
                    />
                );
            })}
        </div>
    );
}

const STORE_GRID = "grid grid-cols-2 items-center gap-x-3 gap-y-1.5 md:grid-cols-[11rem_minmax(0,1fr)_5.5rem_5.5rem]";

/** Expiry by store: a bar for each store, split by expiry group; a tap shows only the lots of the store. */
function StoresCard({ rows, instead, chosen, onChoose }: { rows: StoreBand[]; instead: ReactNode; chosen: string | null; onChoose: (store: string | null) => void }) {
    const { culture } = useViewer();
    const e = words(culture).expiryPage;
    const label = (no: number | null) => e.bands[(no ?? 5) as keyof typeof e.bands];
    return (
        <section className={`${CARD} gap-3`} aria-label={e.stores}>
            <div>
                <h2 className={TITLE}>{e.stores}</h2>
                <p className={NOTE}>{e.storesNote}</p>
            </div>
            {instead ?? (rows.length === 0 ? <p className={NOTE}>{e.noRows}</p> : (
                <ul className="grid gap-1">
                    {rows.filter((r) => r.is_store).map((total) => {
                        const parts = rows.filter((r) => !r.is_store && r.store === total.store && (r.packs ?? 0) > 0);
                        const isChosen = chosen === total.store;
                        return (
                            <li key={total.store}>
                                <button type="button" aria-pressed={isChosen} onClick={() => onChoose(isChosen ? null : total.store)} className={`pointer-coarse:min-h-11 ${STORE_GRID} ${ROW_BUTTON} py-2 text-200 leading-200 ${isChosen ? "bg-muted ring-2 ring-this-year" : ""}`}>
                                    <span className="truncate font-semibold text-foreground max-md:col-span-full">{total.store}</span>
                                    <span className="flex h-5 min-w-0 gap-0.5 overflow-hidden rounded-md bg-muted max-md:col-span-full">
                                        {parts.map((r) => (
                                            <span key={r.expiry_band_no} className={`h-full min-w-0.5 ${partColor(r)}`} style={{ width: `${total.packs ? ((r.packs ?? 0) / total.packs) * 100 : 0}%` }} title={`${label(r.expiry_band_no)}: ${formatWhole(r.packs, culture)} · ${formatShare(total.packs ? (r.packs ?? 0) / total.packs : null, culture)}`} />
                                        ))}
                                    </span>
                                    <span className="font-numeric text-foreground md:text-right">{formatWhole(total.packs, culture)}</span>
                                    <span className="text-right font-numeric font-semibold text-foreground">{formatEuro(total.value, culture)}</span>
                                </button>
                            </li>
                        );
                    })}
                    <li className={`flex flex-wrap gap-x-4 gap-y-1 px-2 pt-1 ${NOTE}`}>
                        {CARDS.map((card) => (
                            <span key={card} className="inline-flex items-center gap-1.5">
                                <span className={`size-2.5 rounded-sm ${["bg-bad", "bg-plan", "bg-this-year/45", "bg-this-year"][card - 1]}`} aria-hidden="true" />
                                {e.bands[card]}
                            </span>
                        ))}
                    </li>
                </ul>
            ))}
        </section>
    );
}

type Column = "name" | "lot" | "store" | "expiry_date" | "packs" | "value";

/** The two columns of numbers share one width. Below a laptop the lot and the store stand under the name; on a phone the date and the numbers take a second line. */
const LOTS_GRID = "grid grid-cols-3 items-center gap-x-3 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_7rem_5.5rem_5.5rem] lg:grid-cols-[minmax(0,1fr)_8rem_10rem_7rem_5.5rem_5.5rem]";
const FROM_LAPTOP = "hidden lg:block";

/** The value of a column for the order; a lot without a date stands after every dated lot, the earliest first. */
function value(row: Lot, key: Column): string | number | null {
    if (key === "name") return row.description;
    if (key === "expiry_date") return toModelDate(row.expiry_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return row[key];
}

const sum = (rows: Lot[], key: "packs" | "value") => rows.reduce((total, r) => total + (r[key] ?? 0), 0);

/** Stock by lot: one row for each lot, the earliest expiry date first, with a search and the total of the rows shown; a tap opens every lot of the product. */
function LotsCard({ rows, instead, pills, search, onSearch, sort, onSort, onOpen }: {
    rows: Lot[]; instead: ReactNode; pills: ReactNode; search: string; onSearch: (search: string) => void;
    sort: Sort<Column>; onSort: (sort: Sort<Column>) => void; onOpen: (row: Lot) => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const e = w.expiryPage;
    const head = (id: Column, label: string, className?: string, end = false) => (
        <span className={className}><SortHead id={id} label={label} sort={sort} onSort={onSort} end={end} className="flex w-full" /></span>
    );
    return (
        <section className={`${CARD} gap-3`} aria-label={e.table}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{instead ? e.table : `${e.table} (${formatWhole(rows.length, culture)})`}</h2>
                    <p className={NOTE}>{e.tableNote}</p>
                </div>
                <div className="w-full sm:w-64"><SearchBox label={e.search} value={search} onChange={onSearch} /></div>
            </div>
            {pills}
            {instead ?? (
                <div className="max-h-[32rem] overflow-y-auto overscroll-contain rounded-xl border border-border" tabIndex={0} aria-label={e.tableBox}>
                    <div className={`${LOTS_GRID} sticky top-0 z-10 border-b border-strong-border bg-card px-3 py-2 ${HEAD}`}>
                        {head("name", e.item)}
                        {head("lot", e.lot, FROM_LAPTOP)}
                        {head("store", e.store, FROM_LAPTOP)}
                        {head("expiry_date", e.expires)}
                        {head("packs", e.quantity, undefined, true)}
                        {head("value", e.value, undefined, true)}
                    </div>
                    <ul className="px-1">
                        {rows.map((r) => {
                            const { name, variant } = splitItemName(r.description ?? w.filterBlank);
                            return (
                                <li key={`${r.item_no}|${r.store}|${r.lot}|${r.expiry_date}`} className="border-b border-border last:border-b-0">
                                    <button type="button" aria-haspopup="dialog" onClick={() => onOpen(r)} className={`pointer-coarse:min-h-11 ${LOTS_GRID} ${ROW_BUTTON} py-2 text-200 leading-200`}>
                                        <span className="grid min-w-0 gap-0.5" title={r.description ?? undefined}>
                                            <span className="truncate font-semibold text-foreground">{name}</span>
                                            {variant && <span className={`truncate ${NOTE}`}>{variant}</span>}
                                            <span className={`truncate lg:hidden ${NOTE}`}>{`${r.lot ?? "–"} · ${r.store}`}</span>
                                        </span>
                                        <span className={`${FROM_LAPTOP} truncate font-numeric text-foreground`} title={r.lot ?? undefined}>{r.lot ?? "–"}</span>
                                        <span className={`${FROM_LAPTOP} truncate text-foreground`}>{r.store}</span>
                                        <ExpiryDate date={r.expiry_date} status={r.status} />
                                        <span className="text-right font-numeric text-foreground">{formatWhole(r.packs, culture)}</span>
                                        <span className="text-right font-numeric font-semibold text-foreground">{formatEuro(r.value, culture)}</span>
                                    </button>
                                </li>
                            );
                        })}
                        {rows.length === 0 && <li className={`px-2 py-3 ${NOTE}`}>{e.noRows}</li>}
                    </ul>
                    {rows.length > 0 && (
                        <div className={`${LOTS_GRID} sticky bottom-0 border-t border-strong-border bg-card px-3 py-2 text-200 leading-200 font-bold text-emphasis-foreground`}>
                            <span>{e.total}</span>
                            <span className={FROM_LAPTOP} />
                            <span className={FROM_LAPTOP} />
                            <span />
                            <span className="text-right font-numeric">{formatWhole(sum(rows, "packs"), culture)}</span>
                            <span className="text-right font-numeric">{formatEuro(sum(rows, "value"), culture)}</span>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

/** The side panel of a product: its quantity and value, every lot in both stores and how the page counts. */
function LotsPanel({ row, lots, onClose }: { row: Lot | null; lots: Lot[]; onClose: () => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const e = w.expiryPage;
    const own = row ? lots.filter((r) => r.item_no === row.item_no) : [];
    return (
        <SidePanel open={row !== null} title={row?.description ?? e.table} subtitle={w.stockPage.todayNote} onClose={onClose}>
            {row && (
                <>
                    <div className="grid grid-cols-2 gap-2.5">
                        <Figure label={e.quantity} value={formatWhole(sum(own, "packs"), culture)} note={e.units} />
                        <Figure label={e.value} value={formatEuro(sum(own, "value"), culture)} note={e.valueNote} end />
                    </div>
                    <Block title={`${e.lots} (${formatWhole(own.length, culture)})`}>
                        <ul>
                            {own.map((r) => (
                                <li key={`${r.store}|${r.lot}|${r.expiry_date}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-border py-2 text-200 leading-200 last:border-b-0">
                                    <span className="truncate font-numeric font-semibold text-foreground">{r.lot ?? "–"}</span>
                                    <span className="text-right font-numeric text-foreground">{formatWhole(r.packs, culture)} {e.units}</span>
                                    <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                                        <ExpiryDate date={r.expiry_date} status={r.status} />
                                        <span className={NOTE}>{r.store}</span>
                                    </span>
                                    <span className={`text-right font-numeric ${NOTE}`}>{formatEuro(r.value, culture)}</span>
                                </li>
                            ))}
                        </ul>
                    </Block>
                    <Block title={w.figureHow}><HowText text={e.how} /></Block>
                </>
            )}
        </SidePanel>
    );
}

/**
 * Stock → Expiry: which lots in the stores of Contoso are expired, which expire next and what they are worth, today
 * whatever the period. A card and a store choose the lots of the table; the filters on the items apply to the whole page.
 */
export function ExpiryPage() {
    const { culture } = useViewer();
    const e = words(culture).expiryPage;
    const { filters } = useContoso();
    const bands = useRows<Band>(stockExpiry.bandsQuery(filters), "h-28");
    const stores = useRows<StoreBand>(stockExpiry.storesQuery(filters), "h-36");
    const lots = useRows<Lot>(stockExpiry.lotsQuery(filters), "h-72");
    const [card, setCard] = useState<Card | null>(null);
    const [store, setStore] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort<Column>>({ key: "expiry_date", descending: false });
    const [open, setOpen] = useState<Lot | null>(null);
    const shown = ordered(
        lots.rows.filter((r) => (card === null || r.expiry_band_no === card) && (store === null || r.store === store) && (matches(r.description, search) || matches(r.lot, search))),
        sort, value, culture,
    );
    const pills = (card !== null || store !== null) && (
        <div className="flex flex-wrap gap-1.5">
            {card !== null && <ChosenPill label={e.band} name={e.bands[card]} all={e.allBands} onClear={() => setCard(null)} />}
            {store !== null && <ChosenPill label={words(culture).stockPage.place} name={store} all={e.allStores} onClear={() => setStore(null)} />}
        </div>
    );
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {bands.instead ?? <Cards rows={bands.rows} chosen={card} onChoose={setCard} />}
            <StoresCard rows={stores.rows} instead={stores.instead} chosen={store} onChoose={setStore} />
            <LotsCard rows={shown} instead={lots.instead} pills={pills} search={search} onSearch={setSearch} sort={sort} onSort={setSort} onOpen={setOpen} />
            <LotsPanel row={open} lots={lots.rows} onClose={() => setOpen(null)} />
        </div>
    );
}
