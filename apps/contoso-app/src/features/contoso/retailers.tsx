import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Search, Sparkles, Store, TrendingUp, UserMinus } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatMonth, formatShare, formatShortEuro, formatWhole, toModelDate, widthOf, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, contosoFilters, contosoItemPartners, contosoItemRetailers, contosoPeriod } from "@/queries";

import { Crumbs, Dot, QueryError, Skeleton, Tag, Tile, type Crumb } from "./parts";

/** The address of the retailers of Contoso → Items. */
export const RETAILERS_HASH = "#contoso/items/retailers";

type Period = contosoPeriod.Period;
type Filters = contosoFilters.Filters;
type Selection = contosoItemPartners.Selection;
type Kpis = contosoItemRetailers.RetailerKpis;
type Row = contosoItemRetailers.RetailerRow;

/** Which retailers the table lists: all, the new ones, or the ones that stopped buying. */
type Group = "all" | "new" | "lost";
/** The table by value, or by packs per month. */
type View = "values" | "packs";
type SortKey = "name" | "sales" | "prior" | "difference" | "share" | "months" | "last_sale";

interface Sort {
    key: SortKey;
    descending: boolean;
}

/** The rows the table shows at first, and each "Show more" adds. */
const PAGE = 50;

/** A date the model gives as a day at midnight, as that day wherever the viewer is. */
function dayOf(value: unknown): Date | null {
    const moment = toModelDate(value);
    if (!moment || Number.isNaN(moment.getTime())) return null;
    return new Date(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate());
}

/** The value a column sorts by; the name sorts as text. */
function sortValue(row: Row, key: Exclude<SortKey, "name">): number | null {
    return key === "last_sale" ? dayOf(row.last_sale)?.getTime() ?? null : row[key];
}

/** The rows by a column, a row without the value last; equal rows by the same days last year. */
function sortRows(rows: Row[], sort: Sort): Row[] {
    return [...rows].sort((a, b) => {
        if (sort.key === "name") {
            const text = (a.name ?? "").localeCompare(b.name ?? "");
            return sort.descending ? -text : text;
        }
        const x = sortValue(a, sort.key);
        const y = sortValue(b, sort.key);
        if (x === null || y === null) {
            if (x !== y) return x === null ? 1 : -1;
        } else if (x !== y) {
            return sort.descending ? y - x : x - y;
        }
        return (b.prior ?? 0) - (a.prior ?? 0);
    });
}

function inGroup(row: Row, group: Group): boolean {
    return group === "all" || (group === "new" ? (row.new ?? 0) > 0 : (row.lost ?? 0) > 0);
}

/** A row of buttons of which one is on, such as the group or the view of the table. */
export function Switch<T extends string>({ label, options, value, onChange }: {
    label: string;
    options: { id: T; label: string; count?: string }[];
    value: T;
    onChange: (value: T) => void;
}) {
    return (
        <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-full border border-strong-border p-0.5">
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    aria-pressed={o.id === value}
                    onClick={() => onChange(o.id)}
                    className={`shrink-0 rounded-full px-3 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-200 leading-200 font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring ${o.id === value ? "bg-accent text-emphasis-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                    {o.label}
                    {o.count !== undefined && <span className="ml-1.5 font-numeric font-normal text-muted-foreground">{o.count}</span>}
                </button>
            ))}
        </div>
    );
}

/**
 * The head of the page: the path back to Items and to the choice, what the page shows, and the
 * last sale in the file of each distributor, so a late file shows before the days since a sale
 * read as a retailer that stopped.
 */
function Head({ crumbs }: { crumbs: Crumb[] }) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoItemRetailers.freshnessQuery });
    const files = rowsOf<contosoItemRetailers.DistributorFreshness>(result.data);
    return (
        <section className="rounded-card border border-border bg-card px-5 py-4" aria-label={w.retailers}>
            <Crumbs crumbs={crumbs} label={w.retailers} />
            <h2 className="mt-1 text-500 leading-500 font-bold tracking-tight text-emphasis-foreground">{w.retailers}</h2>
            <p className="text-200 leading-200 text-muted-foreground">{w.retailersNote}</p>
            {files.length > 0 && (
                <p className="mt-2 text-100 leading-100 text-muted-foreground" title={w.fileDatesNote}>
                    <span className="font-bold uppercase tracking-[0.06em]">{w.fileDates}</span>
                    {files.map((f) => (
                        <Fragment key={f.distributor ?? ""}>
                            {" · "}
                            <span className="whitespace-nowrap">{f.distributor ?? w.filterBlank} <span className="font-semibold text-foreground">{formatDate(dayOf(f.last_sale), culture)}</span></span>
                        </Fragment>
                    ))}
                </p>
            )}
        </section>
    );
}

/** The four tiles; the retailers, the new ones and the ones that stopped also choose the group of the table. */
function KpiTiles({ k, group, onGroup }: { k: Kpis; group: Group; onGroup: (group: Group) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    const sameDays = k.same_days_label ?? String(year - 1);
    const whole = (v: number | null) => formatWhole(v, culture);
    return (
        <div className="grid grid-cols-2 gap-(--grid-gap) lg:grid-cols-4">
            <Tile
                icon={TrendingUp}
                title={w.kpiSellOut}
                value={formatEuro(k.sales, culture, true)}
                full={formatEuro(k.sales, culture)}
                changes={[{ value: k.prior_index, base: k.prior, against: `${w.against} ${year - 1}`, title: `${sameDays}: ${formatEuro(k.prior, culture)}` }]}
                detail={`${sameDays}: ${formatEuro(k.prior, culture, true)}`}
            />
            <Tile
                icon={Store}
                title={w.kpiRetailers}
                value={whole(k.retailers)}
                changes={[{ value: k.retailers_index, base: k.retailers_prior, against: `${w.against} ${year - 1}`, title: `${sameDays}: ${whole(k.retailers_prior)}` }]}
                detail={`${sameDays}: ${whole(k.retailers_prior)}`}
                onClick={() => onGroup("all")}
                pressed={group === "all"}
            />
            <Tile icon={Sparkles} title={w.kpiNewRetailers} value={whole(k.new)} changes={[]} detail={w.newRetailersNote} onClick={() => onGroup("new")} pressed={group === "new"} />
            <Tile icon={UserMinus} title={w.kpiStoppedRetailers} value={whole(k.lost)} changes={[]} detail={w.stoppedRetailersNote} onClick={() => onGroup("lost")} pressed={group === "lost"} />
        </div>
    );
}

/** A head of a column of the table: a tap sorts by it, a second tap the other way round. */
function SortHead({ label, sortKey, sort, onSort, wide, left, children }: {
    label: string;
    sortKey: SortKey;
    sort: Sort;
    onSort: (key: SortKey) => void;
    wide?: boolean;
    left?: boolean;
    children: ReactNode;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const active = sort.key === sortKey;
    const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
    const next = sortKey === "name"
        ? active && !sort.descending ? w.sortZtoA : w.sortAtoZ
        : active && sort.descending ? w.lowestFirst : w.highestFirst;
    return (
        <th scope="col" aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined} className={`${wide ? "hidden sm:table-cell" : ""} px-2 pb-1.5 font-semibold ${left ? "text-left" : "text-right"}`}>
            <button
                type="button"
                onClick={() => onSort(sortKey)}
                title={`${w.sortBy} ${label}: ${next}`}
                aria-label={`${w.sortBy} ${label}: ${next}`}
                className={`pointer-coarse:min-h-11 inline-flex items-center gap-0.5 whitespace-nowrap rounded uppercase tracking-[0.06em] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-emphasis-foreground" : ""}`}
            >
                {children}
                <Arrow className={`size-3 shrink-0 ${active ? "" : "invisible"}`} aria-hidden="true" />
            </button>
        </th>
    );
}

/** The name of a retailer, with the place where it bought most and its cluster under it. */
function NameCell({ row, unlisted, sticky }: { row: Row; unlisted?: boolean; sticky?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const name = unlisted ? w.unlistedRetailers : row.name ?? w.filterBlank;
    const sub = unlisted ? `${formatWhole(row.retailers ?? 0, culture)} ${w.unlistedNote}` : row.place;
    return (
        <th scope="row" className={`max-w-[16rem] py-2 pr-2 text-left font-normal ${sticky ? "sticky left-0 z-10 bg-card" : ""}`} title={[name, sub, row.cluster ? `${w.cluster} ${row.cluster}` : ""].filter(Boolean).join("\n")}>
            <span className={`block truncate text-200 leading-200 font-medium ${unlisted ? "text-muted-foreground" : "text-foreground"}`}>{name}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-100 leading-100 text-muted-foreground">
                {row.cluster && !unlisted && (
                    <span className="shrink-0 rounded-full bg-accent px-1.5 font-semibold text-foreground" title={`${w.cluster} ${row.cluster}`}>{row.cluster}</span>
                )}
                {sub && <span className="truncate">{sub}</span>}
            </span>
        </th>
    );
}

/**
 * The table by value: the retailer; this year with the change against the same days last year;
 * the same days last year; the difference; the share of the sell-out of the choice; the months
 * with a sale this year; the last sale with the days since it. On a phone the retailer, this year
 * and the last sale.
 */
function ValuesTable({ rows, unlisted, sort, onSort, sameDays }: {
    rows: Row[];
    unlisted: Row | undefined;
    sort: Sort;
    onSort: (key: SortKey) => void;
    sameDays: string;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    const short = (v: number | null) => formatShortEuro(v, culture);
    const full = (v: number | null) => formatEuro(v, culture);
    const cell = "px-2 py-2 text-right align-top font-numeric text-200 leading-200 whitespace-nowrap";
    const wide = "hidden sm:table-cell";

    const line = (r: Row, isUnlisted = false) => {
        const tone = isUnlisted ? "text-muted-foreground" : "text-foreground";
        const signed = r.difference === null ? "–" : `${r.difference > 0 ? "+" : ""}${short(r.difference)}`;
        const last = dayOf(r.last_sale);
        return (
            <tr key={isUnlisted ? "unlisted" : r.tax_no} className={`border-b border-border ${isUnlisted ? "border-t border-dashed" : ""}`}>
                <NameCell row={r} unlisted={isUnlisted} />
                <td className={cell}>
                    <span className={`block font-semibold ${isUnlisted ? tone : "text-emphasis-foreground"}`} title={full(r.sales)}>{short(r.sales)}</span>
                    <Tag value={r.prior_index} base={r.prior} label={`${sameDays}: ${full(r.prior)}`} />
                </td>
                <td className={`${cell} ${wide} ${tone}`} title={full(r.prior)}>{short(r.prior)}</td>
                <td className={`${cell} ${wide} ${r.difference === null || r.difference === 0 ? "text-muted-foreground" : r.difference > 0 ? "text-good" : "text-bad"}`} title={full(r.difference)}>{signed}</td>
                <td className={`${cell} ${wide} ${tone}`}>
                    <span className="block">{formatShare(r.share, culture)}</span>
                    <span className="ml-auto mt-1 block h-1 w-14 overflow-hidden rounded-full bg-accent" aria-hidden="true">
                        <span className="block h-full rounded-full bg-this-year" style={{ width: widthOf(r.share, 1) }} />
                    </span>
                </td>
                <td className={`${cell} ${wide} ${tone}`}>{formatWhole(r.months, culture)}</td>
                <td className={`${cell} ${tone}`}>
                    <span className="block">{formatDate(last, culture, last !== null && last.getFullYear() !== year)}</span>
                    {r.days_since !== null && <span className="block text-100 leading-100 text-muted-foreground">{formatWhole(r.days_since, culture)} {w.daysAgo}</span>}
                </td>
            </tr>
        );
    };

    return (
        <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse">
                <thead>
                    <tr className="border-b border-border text-100 leading-100 text-muted-foreground">
                        <SortHead label={w.retailer} sortKey="name" sort={sort} onSort={onSort} left>{w.retailer}</SortHead>
                        <SortHead label={String(year)} sortKey="sales" sort={sort} onSort={onSort}><span className="inline-flex items-center gap-1"><Dot series="this" />{year}</span></SortHead>
                        <SortHead label={String(year - 1)} sortKey="prior" sort={sort} onSort={onSort} wide><span className="inline-flex items-center gap-1"><Dot series="last" />{year - 1}</span></SortHead>
                        <SortHead label={w.difference} sortKey="difference" sort={sort} onSort={onSort} wide>{w.difference}</SortHead>
                        <SortHead label={w.share} sortKey="share" sort={sort} onSort={onSort} wide>{w.share}</SortHead>
                        <SortHead label={w.monthsWithSales} sortKey="months" sort={sort} onSort={onSort} wide>{w.monthsWithSales}</SortHead>
                        <SortHead label={w.lastSale} sortKey="last_sale" sort={sort} onSort={onSort}>{w.lastSale}</SortHead>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => line(r))}
                    {unlisted && line(unlisted, true)}
                    {rows.length === 0 && !unlisted && (
                        <tr><td colSpan={7} className="py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</td></tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}

/**
 * The table by packs per month: the months of this year up to this one, each cell the packs of the
 * retailer in the month, shaded by how near it comes to the retailer's best month of this year,
 * with the same month last year on hover. The retailer stays in sight while the months scroll.
 */
function PacksTable({ rows, unlisted, selection, filters }: {
    rows: Row[];
    unlisted: Row | undefined;
    selection: Selection;
    filters: Filters;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoItemRetailers.monthsQuery(selection, filters) });
    const today = new Date();
    const year = today.getFullYear();
    const months = Array.from({ length: today.getMonth() + 1 }, (_, i) => i + 1);
    const packs = useMemo(() => {
        const byKey = new Map<string, number | null>();
        for (const r of rowsOf<contosoItemRetailers.RetailerMonth>(result.data)) byKey.set(`${r.tax_no ?? ""}-${r.year_month_key}`, r.packs);
        return (tax_no: number | null, y: number, m: number) => byKey.get(`${tax_no ?? ""}-${y * 100 + m}`) ?? null;
    }, [result.data]);

    if (result.data?.status === "error") return <p role="alert" className="mt-3 text-200 leading-200 text-foreground"><ErrorText message={result.data.error.message} /></p>;
    if (!result.data) return <div className="mt-3 h-60 animate-pulse rounded-md bg-hover" aria-busy="true" />;

    const line = (r: Row, isUnlisted = false) => {
        const best = Math.max(0, ...months.map((m) => packs(r.tax_no, year, m) ?? 0));
        return (
            <tr key={isUnlisted ? "unlisted" : r.tax_no} className={`border-b border-border ${isUnlisted ? "border-t border-dashed" : ""}`}>
                <NameCell row={r} unlisted={isUnlisted} sticky />
                {months.map((m) => {
                    const value = packs(r.tax_no, year, m);
                    const before = packs(r.tax_no, year - 1, m);
                    const month = formatMonth(new Date(year, m - 1, 1), culture);
                    const shade = value !== null && value > 0 && best > 0 ? Math.round(6 + 29 * (value / best)) : 0;
                    return (
                        <td
                            key={m}
                            className="min-w-[3.25rem] px-1.5 py-2 text-right font-numeric text-200 leading-200 text-foreground"
                            style={shade ? { backgroundColor: `color-mix(in srgb, var(--color-this-year) ${shade}%, transparent)` } : undefined}
                            title={`${w.packs} · ${month} ${year}: ${formatWhole(value, culture)}\n${w.packs} · ${month} ${year - 1}: ${formatWhole(before, culture)}`}
                        >
                            {value === null ? <span className="text-muted-foreground">·</span> : formatWhole(value, culture)}
                        </td>
                    );
                })}
            </tr>
        );
    };

    return (
        <>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse">
                    <thead>
                        <tr className="border-b border-border text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                            <th scope="col" className="sticky left-0 z-10 bg-card pb-1.5 pr-2 text-left font-semibold">{w.retailer}</th>
                            {months.map((m) => (
                                <th key={m} scope="col" className="px-1.5 pb-1.5 text-right font-semibold whitespace-nowrap">{formatMonth(new Date(year, m - 1, 1), culture)}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => line(r))}
                        {unlisted && line(unlisted, true)}
                    </tbody>
                </table>
            </div>
            <p className="mt-2 text-100 leading-100 text-muted-foreground">{w.packsShadeNote}</p>
        </>
    );
}

/**
 * The retailers of the choice: the groups, a search, the table by value or by packs per month, and
 * the rows 50 at a time. The sell-out without a retailer in the list of retailers stands last as
 * one row, in grey, whatever the order, so the rows add up to the tiles.
 */
function RetailerTable({ rows, k, group, onGroup, selection, filters }: {
    rows: Row[];
    k: Kpis;
    group: Group;
    onGroup: (group: Group) => void;
    selection: Selection;
    filters: Filters;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const [view, setView] = useState<View>("values");
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<Sort>({ key: "sales", descending: true });
    const [limit, setLimit] = useState(PAGE);
    const sameDays = k.same_days_label ?? String(new Date().getFullYear() - 1);

    const term = search.trim().toLowerCase();
    const listed = sortRows(rows.filter((r) => r.tax_no !== null && inGroup(r, group) && (!term || (r.name ?? "").toLowerCase().includes(term))), sort);
    const blank = rows.find((r) => r.tax_no === null);
    const unlisted = blank && inGroup(blank, group) && !term ? blank : undefined;
    const shown = listed.slice(0, limit);

    const onSort = (key: SortKey) => {
        setSort(sort.key === key ? { key, descending: !sort.descending } : { key, descending: key !== "name" });
        setLimit(PAGE);
    };

    return (
        <section className="flex flex-col rounded-card border border-border bg-card p-5" aria-label={w.retailers}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <Switch
                    label={w.retailerGroup}
                    value={group}
                    onChange={(g) => {
                        onGroup(g);
                        setLimit(PAGE);
                    }}
                    options={[
                        { id: "all", label: w.groupAll },
                        { id: "new", label: w.groupNew, count: formatWhole(k.new, culture) },
                        { id: "lost", label: w.groupStopped, count: formatWhole(k.lost, culture) },
                    ]}
                />
                <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 rounded-full border border-strong-border px-2.5 py-1 focus-within:ring-2 focus-within:ring-ring">
                        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setLimit(PAGE);
                            }}
                            placeholder={w.searchRetailer}
                            aria-label={w.searchRetailer}
                            className="pointer-coarse:-my-1 pointer-coarse:min-h-11 w-40 bg-transparent text-200 leading-200 text-foreground outline-none placeholder:text-muted-foreground"
                        />
                    </label>
                    <Switch
                        label={w.retailerView}
                        value={view}
                        onChange={setView}
                        options={[{ id: "values", label: w.viewValues }, { id: "packs", label: w.viewPacks }]}
                    />
                </div>
            </div>

            {view === "values" ? (
                <ValuesTable rows={shown} unlisted={unlisted} sort={sort} onSort={onSort} sameDays={sameDays} />
            ) : (
                <PacksTable rows={shown} unlisted={unlisted} selection={selection} filters={filters} />
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-200 leading-200 text-muted-foreground">
                <span>{formatWhole(shown.length, culture)} / {formatWhole(listed.length, culture)} {w.retailersUnit}</span>
                {listed.length > shown.length && (
                    <button
                        type="button"
                        onClick={() => setLimit(limit + PAGE)}
                        className="pointer-coarse:min-h-11 rounded-full border border-strong-border px-3 py-1 font-semibold text-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {w.showMore}
                    </button>
                )}
            </div>
        </section>
    );
}

/**
 * Contoso → Items → Retailers: the distributors' sales to the retailers (the sell-out) of the
 * chosen family or item, or of every item, under the period and the filters of Items. Every
 * value comes from a measure of the model (`item-retailers.ts`).
 */
export function RetailersView({ period, filters, selection, crumbs }: {
    period: Period;
    filters: Filters;
    selection: Selection;
    crumbs: Crumb[];
}) {
    const [group, setGroup] = useState<Group>("all");
    const kpis = useSemanticModelQuery({ connection, query: contosoItemRetailers.kpisQuery(period, selection, filters) });
    const table = useSemanticModelQuery({ connection, query: contosoItemRetailers.tableQuery(period, selection, filters) });
    const k = rowsOf<Kpis>(kpis.data)[0];
    const rows = rowsOf<Row>(table.data);

    return (
        <>
            <Head crumbs={crumbs} />
            {kpis.data?.status === "error" ? (
                <QueryError message={kpis.data.error.message} />
            ) : !k ? (
                <div className="grid grid-cols-2 gap-(--grid-gap) lg:grid-cols-4">
                    {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}
                </div>
            ) : (
                <KpiTiles k={k} group={group} onGroup={setGroup} />
            )}
            {table.data?.status === "error" ? (
                <QueryError message={table.data.error.message} />
            ) : !table.data || !k ? (
                <Skeleton className="h-80" />
            ) : (
                <RetailerTable rows={rows} k={k} group={group} onGroup={setGroup} selection={selection} filters={filters} />
            )}
        </>
    );
}
