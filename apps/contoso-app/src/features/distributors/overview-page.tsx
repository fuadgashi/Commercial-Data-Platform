import { useState, type ReactNode } from "react";
import { BadgeEuro, ChevronRight, CircleAlert, CircleCheck, CircleHelp, CircleOff, PackagePlus, ShoppingCart, Sparkles, Store, type LucideIcon } from "lucide-react";

import { HowText } from "@/features/contoso/figure-panel";
import { Block, SidePanel } from "@/features/contoso/partners-page";
import { PeriodBar } from "@/features/contoso/period-picker";
import { Switch } from "@/features/contoso/retailers";
import { Figure, OpenTitle, Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatMonthYear, formatPercent, formatShare, formatWhole, toModelDate, words } from "@/lib/format";
import { distributorsOverview } from "@/queries";
import type { Cause, DistributorFile, GroupStock, Growth, Shared, SharedKey, SharedRetailer, StockItem } from "@/queries/distributors/overview";
import type { Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";

import { ChosenPill, SalesBoard, SearchBox } from "./sales-board";
import { CARD, HEAD, LIST_BOX, LIST_HEAD, matches, NOTE, ROW_BUTTON, TITLE } from "./shared";
import { useRows } from "./use-rows";

// ---------------------------------------------------------------------------------------------
// The sales

/** Sales of the distributors: the sales card with one row per distributor. */
function SalesCard({ period, filters, latest, monthly, chosen, onChoose }: { period: Period; filters: Filters; latest: Date | null; monthly: string; chosen: string | null; onChoose: (name: string | null) => void }) {
    const { culture } = useViewer();
    const d = words(culture).distributorsPage;
    return (
        <SalesBoard
            by="distributor"
            period={period}
            query={distributorsOverview.salesQuery(period, filters)}
            weeksQuery={distributorsOverview.weeksQuery(filters, chosen)}
            w={{ title: d.sales, pick: d.pickRow, column: d.distributor, all: d.allDistributors, tipSales: d.tipSales, tipPlan: d.tipPlan }}
            chosen={chosen}
            onChoose={onChoose}
            late={latest}
            monthly={monthly}
        />
    );
}

// ---------------------------------------------------------------------------------------------
// The stock

const STOCK_GRID = "grid grid-cols-[minmax(0,1fr)_repeat(3,3rem)] items-center gap-x-2";

/** The products of the side panel of the stock, the largest stock first, each with the days it lasts, under a search by product. */
function StockItems({ group, filters }: { group: string | null; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const [search, setSearch] = useState("");
    const { rows, instead } = useRows<StockItem>(distributorsOverview.stockItemsQuery(group, filters), "h-72");
    if (instead) return instead;
    if (rows.length === 0) return <p className="text-200 leading-200 text-muted-foreground">{d.noStock}</p>;
    const grid = "grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem] items-center gap-x-3";
    const shown = rows.filter((r) => matches(r.description, search));
    return (
        <div className="grid gap-2">
            <SearchBox label={d.searchItem} value={search} onChange={setSearch} />
            <div className={LIST_BOX} tabIndex={0}>
                <div className={`${grid} ${LIST_HEAD}`}>
                    <span>{w.itemColumn} ({formatWhole(shown.length, culture)})</span>
                    <span className="text-right">{d.quantity}</span>
                    <span className="text-right">{d.days}</span>
                </div>
                <ul>
                    {shown.map((r) => (
                        <li key={r.item_no} className={`${grid} border-b border-border px-3 py-1.5 text-100 leading-100 last:border-b-0`}>
                            <span className="truncate font-semibold text-foreground" title={r.description ?? undefined}>{r.description ?? w.filterBlank}</span>
                            <span className="text-right font-numeric text-foreground">{formatWhole(r.packs, culture)}</span>
                            <span className="text-right font-numeric text-muted-foreground">{formatWhole(r.cover, culture)}</span>
                        </li>
                    ))}
                    {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{w.filterNothing}</li>}
                </ul>
            </div>
        </div>
    );
}

/**
 * Stock of the distributors, today whatever the period, a small card: the quantity, the number of products in
 * stock and the days it lasts on one line, then the same for each supply group. A tap on the title opens the side panel of
 * all the stock, a tap on a row the one of the group: how the stock is calculated and its products.
 */
function StockCard({ filters }: { filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const [open, setOpen] = useState(false);
    const [group, setGroup] = useState<GroupStock | null>(null);
    const { rows, instead } = useRows<GroupStock>(distributorsOverview.stockQuery(filters), "h-72");
    const total = rows.find((r) => r.is_total);
    const whole = (v: number | null) => formatWhole(v, culture);
    const show = (row: GroupStock | null) => {
        setGroup(row);
        setOpen(true);
    };
    const shown = group ?? total;

    return (
        <section className={`relative ${CARD} gap-3`} aria-label={d.stock}>
            <div>
                <OpenTitle title={d.stock} onOpen={() => show(null)} />
                <p className={NOTE}>{d.stockNote}</p>
            </div>
            {instead ?? (!total ? <p className="text-200 leading-200 text-muted-foreground">{d.noStock}</p> : (
                <>
                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-200 leading-200 text-muted-foreground">
                        {[
                            { value: total.packs, unit: d.units, tip: d.tipStock },
                            { value: total.products, unit: d.productsWord, tip: d.tipStockItems },
                            { value: total.cover, unit: d.daysWord, tip: d.tipCover },
                        ].map((f) => <span key={f.unit} className="relative z-[1] cursor-help whitespace-nowrap" title={f.tip}><span className="font-numeric font-semibold text-foreground">{whole(f.value)}</span> {f.unit}</span>)}
                    </p>
                    <div className="relative z-[1]">
                        <div className={`${STOCK_GRID} border-b border-strong-border px-2 pb-2 ${HEAD}`}>
                            <span>{d.distributor}</span>
                            <span className="text-right">{d.quantity}</span>
                            <span className="text-right">{w.tabItems}</span>
                            <span className="text-right">{d.days}</span>
                        </div>
                        <ul>
                            {rows.filter((r) => !r.is_total && r.supply_group !== null).map((r) => (
                                <li key={r.supply_group} className="border-b border-border last:border-b-0">
                                    {r.packs === null ? (
                                        <p className="flex items-center justify-between gap-3 px-2 py-2.5 text-200 leading-200">
                                            <span className="truncate font-semibold text-foreground">{r.members}</span>
                                            <span className="text-muted-foreground">{d.noCount}</span>
                                        </p>
                                    ) : (
                                        <button type="button" aria-haspopup="dialog" onClick={() => show(r)} className={`pointer-coarse:min-h-11 ${STOCK_GRID} ${ROW_BUTTON} py-1.5 text-200 leading-200`}>
                                            <span className="grid min-w-0">
                                                <span className="truncate font-semibold text-foreground">{r.members}</span>
                                                <span className={NOTE}>{d.counted} {formatDate(toModelDate(r.count_date), culture)}</span>
                                            </span>
                                            <span className="text-right font-numeric font-semibold text-foreground">{whole(r.packs)}</span>
                                            <span className="text-right font-numeric text-foreground">{whole(r.products)}</span>
                                            <span className="text-right font-numeric text-foreground">{whole(r.cover)}</span>
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>
                </>
            ))}
            <SidePanel open={open} title={group?.members ?? d.stock} subtitle={d.stockNote} onClose={() => setOpen(false)}>
                {open && shown && (
                    <>
                        <div className="grid grid-cols-3 gap-2.5">
                            <Figure label={d.quantity} value={whole(shown.packs)} note={d.units} />
                            <Figure label={w.tabItems} value={whole(shown.products)} note={d.inStock} />
                            <Figure label={d.lasts} value={whole(shown.cover)} note={d.daysWord} />
                        </div>
                        <Block title={w.figureHow}><HowText text={d.howStock} /></Block>
                        <Block title={d.stockItems}><StockItems group={group?.supply_group ?? null} filters={filters} /></Block>
                    </>
                )}
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The growth

const CAUSE_ICON: Record<Cause, LucideIcon> = {
    units: ShoppingCart, added: PackagePlus, new_products: Sparkles, new_retailers: Store, stopped: CircleOff, no_retailer: CircleHelp, price: BadgeEuro,
};

/**
 * Where the growth comes from: the change against the same days last year beside the title, then the model's seven
 * causes, which add up to it, each with a bar from a line at zero, a fall to the left in red and a rise
 * to the right in green. With a distributor chosen, its name under the title and its causes alone. A cause under the pointer, or with the focus after a tap, says what it counts.
 */
function GrowthCard({ period, filters, chosen }: { period: Period; filters: Filters; chosen: string | null }) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const { rows, instead } = useRows<Growth>(distributorsOverview.growthQuery(period, filters, chosen), "h-72");
    const g = rows[0];
    const compared = g !== undefined && (g.prior ?? 0) !== 0;
    const tone = (v: number) => (v > 0 ? "text-good" : v < 0 ? "text-bad" : "text-muted-foreground");
    const signed = (v: number) => `${v > 0 ? "+" : ""}${formatEuro(v, culture)}`;
    const max = Math.max(1, ...distributorsOverview.CAUSES.map((c) => Math.abs(g?.[c] ?? 0)));

    return (
        <section className={`${CARD} gap-4`} aria-label={d.growth}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div>
                    <h2 className={TITLE}>{d.growth}</h2>
                    <p className={NOTE}>{chosen ?? d.allDistributors}</p>
                </div>
                {compared && (
                    <p className="flex items-baseline gap-2 text-200 leading-200">
                        <span className={`font-numeric text-400 leading-400 font-bold whitespace-nowrap ${tone(g.change ?? 0)}`}>{signed(g.change ?? 0)}</span>
                        <Percent value={g.prior_index} base={g.prior} />
                    </p>
                )}
            </div>
            {instead ?? (!compared ? <p className="text-200 leading-200 text-muted-foreground">{w.noDrivers}</p> : (
                <ul className="-mx-2 grid flex-1 content-around gap-0.5">
                    {distributorsOverview.CAUSES.map((cause) => {
                        const v = g[cause] ?? 0;
                        const Icon = CAUSE_ICON[cause];
                        return (
                            <li
                                key={cause}
                                tabIndex={0}
                                aria-describedby={`cause-${cause}`}
                                className="group relative grid cursor-help grid-cols-[1.75rem_minmax(0,1.5fr)_minmax(0,1fr)_5.75rem] lg:grid-cols-[1.75rem_16rem_minmax(0,1fr)_5.75rem] items-center gap-x-2.5 rounded-lg px-2 py-1 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <span className="grid size-7 place-items-center rounded-lg bg-muted text-brand-foreground"><Icon className="size-3.5" aria-hidden="true" /></span>
                                <span className="text-200 leading-200 font-semibold text-foreground">{d.cause[cause].name}</span>
                                <span className="relative block h-2 rounded-full bg-muted" aria-hidden="true">
                                    {v !== 0 && <span className={`absolute inset-y-0 ${v < 0 ? "rounded-l-full bg-bad" : "rounded-r-full bg-good"}`} style={{ [v < 0 ? "right" : "left"]: "50%", width: `${(Math.abs(v) / max) * 50}%`, minWidth: 2 }} />}
                                    <span className="absolute inset-y-[-4px] left-1/2 w-px bg-muted-foreground" />
                                </span>
                                <span className={`text-right font-numeric text-200 leading-200 font-semibold whitespace-nowrap ${tone(v)}`}>{signed(v)}</span>
                                <span
                                    id={`cause-${cause}`}
                                    role="tooltip"
                                    className="pointer-events-none invisible absolute inset-x-2 bottom-full z-10 mb-1 rounded-xl border border-strong-border bg-card px-3.5 py-2.5 text-200 leading-200 text-foreground opacity-0 shadow-container-16 transition-opacity group-hover:visible group-hover:opacity-100 group-focus:visible group-focus:opacity-100 motion-reduce:transition-none"
                                >
                                    {d.cause[cause].tip}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            ))}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The shared retailers

const SHARED: { key: SharedKey; color: string }[] = [
    { key: "three", color: "bg-this-year" },
    { key: "two", color: "bg-signal" },
    { key: "one", color: "bg-last-year" },
];

/** Every retailer of one group whose name holds the search, the largest first, each with the distributors it buys from. */
function SharedList({ group, search, filters }: { group: SharedKey; search: string; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const { rows, instead } = useRows<SharedRetailer>(distributorsOverview.sharedListQuery(group, filters), "h-80");
    if (instead) return instead;
    const shown = rows.filter((r) => matches(r.name, search));
    return (
        <div className={LIST_BOX} tabIndex={0}>
            <div className={`flex justify-between gap-3 ${LIST_HEAD}`}>
                <span>{w.colRetailers} ({formatWhole(shown.length, culture)})</span>
                <span>{w.kpiSales}</span>
            </div>
            <ol>
                {shown.map((r) => (
                    <li key={r.outlet_key} className="flex items-center justify-between gap-3 border-b border-border px-3 py-1.5 text-100 leading-100 last:border-b-0">
                        <span className="grid min-w-0">
                            <span className="truncate font-semibold text-foreground" title={r.name ?? undefined}>{r.name ?? w.distributorsPage.noRetailerName}</span>
                            <span className="truncate text-muted-foreground">{r.names}</span>
                        </span>
                        <span className="font-numeric whitespace-nowrap text-foreground">{formatEuro(r.sales, culture)}</span>
                    </li>
                ))}
                {shown.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{w.filterNothing}</li>}
            </ol>
        </div>
    );
}

/** The side panel of the shared retailers: the three groups with their number, then a search by the name of the retailer over the list of the open group. */
function SharedPanel({ first, counts, filters }: { first: SharedKey; counts: Shared | undefined; filters: Filters }) {
    const { culture } = useViewer();
    const d = words(culture).distributorsPage;
    const [group, setGroup] = useState(first);
    const [search, setSearch] = useState("");
    return (
        <>
            <Switch<SharedKey> label={d.shared} value={group} onChange={setGroup} options={SHARED.map(({ key }) => ({ id: key, label: d.fromShort[key], count: formatWhole(counts?.[key] ?? 0, culture) }))} />
            <div className="grid gap-2">
                <SearchBox label={d.searchRetailerName} value={search} onChange={setSearch} />
                <SharedList group={group} search={search} filters={filters} />
            </div>
        </>
    );
}

/**
 * Shared retailers, this year whatever the period: the retailers that buy from three or more
 * distributors, from two and from one, as one bar and three rows with the number and the share. A tap
 * on a row opens the side panel with the retailers of the group.
 */
function SharedCard({ filters }: { filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const d = w.distributorsPage;
    const [open, setOpen] = useState(false);
    const [group, setGroup] = useState<SharedKey>("three");
    const { rows, instead } = useRows<Shared>(distributorsOverview.sharedQuery(filters), "h-72");
    const s = rows[0];
    const total = s ? (s.one ?? 0) + (s.two ?? 0) + (s.three ?? 0) : 0;

    return (
        <section className={`${CARD} gap-3`} aria-label={d.shared}>
            <div>
                <h2 className={TITLE}>{d.shared}</h2>
                <p className={NOTE}>{d.sharedNote}</p>
            </div>
            {instead ?? (total === 0 ? <p className="text-200 leading-200 text-muted-foreground">{w.filterNothing}</p> : (
                <>
                    <p className="text-200 leading-200 text-muted-foreground"><span className="font-numeric font-semibold text-foreground">{formatWhole(total, culture)}</span> {d.namedRetailers}</p>
                    <span className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                        {SHARED.map(({ key, color }) => <span key={key} className={color} style={{ width: `${((s[key] ?? 0) / total) * 100}%` }} />)}
                    </span>
                    <ul className="-mx-2 grid flex-1 content-around">
                        {SHARED.map(({ key, color }) => (
                            <li key={key}>
                                <button
                                    type="button"
                                    aria-haspopup="dialog"
                                    onClick={() => {
                                        setGroup(key);
                                        setOpen(true);
                                    }}
                                    className={`pointer-coarse:min-h-11 ${ROW_BUTTON} grid grid-cols-[0.5rem_minmax(0,1fr)_3rem_3rem_1rem] items-center gap-x-2.5 py-1.5 text-200 leading-200`}
                                >
                                    <span className={`size-2 rounded-full ${color}`} aria-hidden="true" />
                                    <span className="font-semibold text-foreground">{d.from[key]}</span>
                                    <span className="text-right font-numeric font-semibold text-foreground">{formatWhole(s[key] ?? 0, culture)}</span>
                                    <span className="text-right font-numeric text-muted-foreground">{formatPercent((s[key] ?? 0) / total, culture)}</span>
                                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                                </button>
                            </li>
                        ))}
                    </ul>
                    <p className={NOTE}>{d.sharedLeft}</p>
                </>
            ))}
            <SidePanel open={open} title={d.shared} subtitle={d.sharedNote} onClose={() => setOpen(false)}>
                {open && <SharedPanel first={group} counts={s} filters={filters} />}
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The files

const FILES_GRID = "grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] sm:items-center";

/**
 * Quality of the files: under the title, in words, when a file is complete; then one row per distributor with
 * the model's verdict on its file, up to when it holds sales and whether by day or as one amount a month,
 * and the share of the sales that names the retailer, as a number and a bar.
 */
function FilesCard({ files, instead }: { files: DistributorFile[]; instead: ReactNode }) {
    const { culture } = useViewer();
    const d = words(culture).distributorsPage;
    return (
        <section className={`${CARD} gap-3`} aria-label={d.files}>
            <div className="grid gap-1">
                <h2 className={TITLE}>{d.files}</h2>
                <p className={NOTE}>{d.filesNote}</p>
            </div>
            {instead ?? (
                <div className="flex flex-1 flex-col">
                    <div className={`${FILES_GRID} border-b border-strong-border pb-2 ${HEAD}`}>
                        <span className="hidden sm:block">{d.distributor}</span>
                        <span>{d.salesUpTo}</span>
                        <span>{d.named}</span>
                    </div>
                    <ul className="grid flex-1 auto-rows-fr">
                        {files.map((f) => {
                            const good = f.complete === 1;
                            const Icon = good ? CircleCheck : CircleAlert;
                            const monthly = f.monthly === 1;
                            const day = toModelDate(f.latest);
                            return (
                                <li key={f.distributor ?? ""} className={`${FILES_GRID} border-b border-border py-2 text-200 leading-200 last:border-b-0`}>
                                    <span className="col-span-2 flex min-w-0 items-center justify-between gap-2 sm:col-span-1 sm:grid sm:justify-start sm:gap-0">
                                        <span className="truncate font-semibold text-emphasis-foreground">{f.distributor}</span>
                                        <span className={`inline-flex items-center gap-1 text-100 leading-100 font-semibold ${good ? "text-good" : "text-bad"}`}><Icon className="size-3.5" aria-hidden="true" />{good ? d.complete : d.incomplete}</span>
                                    </span>
                                    <span className="grid min-w-0">
                                        <span className="font-semibold text-foreground">{monthly ? (day ? formatMonthYear(day, culture) : "–") : `${formatDate(day, culture)}, ${d.daysAgo(formatWhole(f.days_since, culture))}`}</span>
                                        <span className={NOTE}>{monthly ? d.monthly : d.daily}</span>
                                    </span>
                                    <span className="grid min-w-0 gap-1.5">
                                        <span className="font-numeric font-semibold text-foreground">{formatShare(f.named ?? 0, culture)}</span>
                                        <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-this-year" style={{ width: `${Math.min(1, f.named ?? 0) * 100}%` }} /></span>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/** Distributors → Overview: what the distributors sold to the retailers, the stock they hold, where the growth comes from, the retailers they share and how far their files reach. */
export function DistributorsPage() {
    const { culture } = useViewer();
    const d = words(culture).distributorsPage;
    const { period, filters, setPeriod } = useContoso();
    const [chosen, setChosen] = useState<string | null>(null);
    const { rows: files, instead: filesInstead } = useRows<DistributorFile>(distributorsOverview.filesQuery, "h-36");
    const days = files.flatMap((f) => toModelDate(f.latest) ?? []);
    const latest = days.length > 0 ? new Date(Math.max(...days.map((x) => x.getTime()))) : null;
    const monthly = files.filter((f) => f.monthly === 1).map((f) => f.distributor).join(", ");

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <div className={`flex flex-wrap items-center gap-3 ${chosen === null ? "max-lg:hidden" : ""}`}>
                <PeriodBar period={period} onChange={setPeriod} />
                {chosen !== null && <ChosenPill label={d.distributor} name={chosen} all={d.allDistributors} onClear={() => setChosen(null)} />}
            </div>
            <div className="grid gap-(--grid-gap) min-[87.5rem]:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
                <SalesCard period={period} filters={filters} latest={latest} monthly={monthly} chosen={chosen} onChoose={setChosen} />
                <div className="grid min-w-0 gap-(--grid-gap) lg:grid-cols-2 min-[87.5rem]:grid-cols-1 min-[87.5rem]:grid-rows-[auto_1fr]">
                    <StockCard filters={filters} />
                    <SharedCard filters={filters} />
                </div>
            </div>
            <div className="grid gap-(--grid-gap) min-[87.5rem]:grid-cols-2">
                <GrowthCard period={period} filters={filters} chosen={chosen} />
                <FilesCard files={files} instead={filesInstead} />
            </div>
        </div>
    );
}
