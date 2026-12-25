import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { SidePanel } from "@/features/contoso/partners-page";
import { Switch } from "@/features/contoso/retailers";
import { Figure, Percent } from "@/features/contoso/profit-page";
import { useImport } from "@/hooks/import.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatEuro, formatPrice, formatShare, formatShortEuro, formatWhole } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, importOverview, importSuppliers } from "@/queries";
import type { MarketFilters } from "@/queries/import/filters";
import type { Figures, Product, Segment, Split, SplitKind } from "@/queries/import/overview";
import type { Supplier } from "@/queries/import/suppliers";
import { CARD, NOTE, TITLE, useCustomsYear, useWords, waiting } from "./shared";
import { Signed } from "./table";

// ---------------------------------------------------------------------------------------------
// The figures and the bridge

/** Market: the import value, the quantity, the value per unit and the importers of the latest customs year, each with the year before and the change. */
function FiguresCard({ f, year }: { f: Figures; year: number | null }) {
    const { culture, t } = useWords();
    const before = year === null ? "" : `${year - 1}: `;
    return (
        <section className={CARD} aria-label={t.figuresTitle}>
            <h2 className="sr-only">{t.figuresTitle}</h2>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <Figure label={t.value} value={formatShortEuro(f.value, culture)} note={`${before}${formatShortEuro(f.value_prior, culture)}`} tip={t.tipValue}>
                    <Percent value={f.value_index} base={f.value_prior} />
                </Figure>
                <Figure label={t.quantity} value={formatWhole(f.packs, culture)} note={`${before}${formatWhole(f.packs_prior, culture)}`} tip={t.tipQuantity} end>
                    <Percent value={f.packs_index} base={f.packs_prior} />
                </Figure>
                <Figure label={t.price} value={formatPrice(f.price, culture)} note={`${before}${formatPrice(f.price_prior, culture)}`} tip={t.tipPrice}>
                    <Percent value={f.price_index} base={f.price_prior} />
                </Figure>
                <Figure label={t.importers} value={formatWhole(f.importers, culture)} note={`${before}${formatWhole(f.importers_prior, culture)} · ${t.manufacturers(formatWhole(f.manufacturers, culture))}`} tip={t.tipImporters} end />
            </div>
        </section>
    );
}

/**
 * What moved the import value: the import value of the year before, the four effects that add up to the change, each
 * a bar that starts where the one above it ends, green when it adds and red when it takes, and the latest year. Under each
 * effect what it stands on: the units and the value per unit of both years, and the year of the new and the dropped
 * products. The effects come from the model; the app only lays them end to end.
 */
function BridgeCard({ f, year }: { f: Figures; year: number | null }) {
    const { culture, t } = useWords();
    const effects = (["packs", "price", "new", "dropped"] as const).map((k) => ({ key: k, value: f[`bridge_${k}`] ?? 0 }));
    let running = f.value_prior ?? 0;
    const steps = effects.map((e) => {
        const from = running;
        running += e.value;
        return { ...e, from, to: running };
    });
    const top = Math.max(1, f.value_prior ?? 0, f.value ?? 0, ...steps.map((s) => Math.max(s.from, s.to)));
    const pct = (v: number) => `${(Math.max(0, v) / top) * 100}%`;
    const latest = year === null ? "–" : String(year);
    const prior = year === null ? "–" : String(year - 1);
    const basis = {
        packs: `${formatWhole(f.packs_prior, culture)} → ${formatWhole(f.packs, culture)} ${t.units}`,
        price: `${formatPrice(f.price_prior, culture)} → ${formatPrice(f.price, culture)}`,
        new: t.onlyIn(latest),
        dropped: t.onlyIn(prior),
    };
    const line = (label: ReactNode, tip: string | undefined, bar: ReactNode, amount: ReactNode) => (
        <li className="grid grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)_7.5rem] items-center gap-x-3 max-md:grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_6rem] max-md:gap-x-2 border-b border-border py-2 text-200 leading-200 last:border-b-0" title={tip}>
            <span className="grid min-w-0">{label}</span>
            <span className="relative h-5">{bar}</span>
            <span className="text-right">{amount}</span>
        </li>
    );
    const total = (v: number | null, tone: string) => <span className={`absolute inset-y-0 left-0 rounded-[3px] ${tone}`} style={{ width: pct(v ?? 0) }} />;

    return (
        <section className={CARD} aria-label={t.bridgeTitle}>
            <div>
                <h2 className={TITLE}>{t.bridgeTitle}</h2>
                <p className={NOTE}>{t.bridgeNote}</p>
            </div>
            <ul className="grid">
                {line(<span className="font-semibold text-foreground">{prior}</span>, undefined, total(f.value_prior, "bg-last-year"), <span className="font-numeric font-semibold text-foreground">{formatEuro(f.value_prior, culture)}</span>)}
                {steps.map((s) =>
                    line(
                        <>
                            <span className="truncate text-foreground">{t.bridge[s.key]}</span>
                            <span className={`truncate font-numeric ${NOTE}`}>{basis[s.key]}</span>
                        </>,
                        t.bridgeTip[s.key],
                        <span className={`absolute inset-y-0.5 rounded-[3px] ${s.value >= 0 ? "bg-good" : "bg-bad"}`} style={{ left: pct(Math.min(s.from, s.to)), width: pct(Math.abs(s.value)), minWidth: s.value === 0 ? 0 : 2 }} />,
                        <Signed value={f[`bridge_${s.key}`]} />,
                    ),
                )}
                {line(<span className="font-semibold text-foreground">{latest}</span>, undefined, total(f.value, "bg-this-year"), <span className="font-numeric font-semibold text-emphasis-foreground">{formatEuro(f.value, culture)}</span>)}
            </ul>
            <p className={`mt-auto border-t border-border pt-2 text-200 leading-200 ${NOTE}`}>
                {t.colChange}: <Signed value={f.value_variance} /> <Percent value={f.value_index} base={f.value_prior} />
            </p>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// Where the market is

/** The ways to split the market on the page: the segment first, then the splits of the model. */
type Kind = "segment" | SplitKind;

const KINDS: readonly Kind[] = ["segment", "classGroup", "form", "country"];

/** The query of a kind: the segments carry the value per unit and the leading importer too. */
function kindQuery(kind: Kind, filters: MarketFilters): string {
    return kind === "segment" ? importOverview.segmentsQuery(filters) : importOverview.splitQuery(kind, filters);
}

/** The name of a row; a class group's leading letter, such as the C of "C Household care", as a tag. */
function RowName({ name, kind }: { name: string | null; kind: Kind }) {
    const match = kind === "classGroup" && name ? /^([A-Z])\s+(.+)$/.exec(name) : null;
    return (
        <span className="truncate font-semibold text-foreground" title={name ?? undefined}>
            {match && <span className="mr-1.5 inline-block min-w-5 rounded bg-muted px-1 text-center text-100 leading-100 font-semibold text-muted-foreground">{match[1]}</span>}
            {match ? match[2] : (name ?? "–")}
        </span>
    );
}

/**
 * A bullet bar on one scale: the year before as a wide light band, the latest year as a thin dark bar along its middle, so
 * a bar that runs past the band grew and one that stops short of it shrank.
 */
function YearBar({ value, prior, max }: { value: number | null; prior: number | null; max: number }) {
    const pct = (v: number | null) => `${(Math.max(0, v ?? 0) / max) * 100}%`;
    return (
        <span className="relative block h-2.5" aria-hidden="true">
            <span className="absolute inset-y-0 left-0 rounded-full bg-last-year/45" style={{ width: pct(prior) }} />
            <span className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-this-year" style={{ width: pct(value), minWidth: (value ?? 0) > 0 ? 2 : 0 }} />
        </span>
    );
}

/** The figures of one row at the top of its side panel, in one block: both years, the change and the growth; for a segment its leading importer and value per unit under them. */
function PanelFigures({ row, year }: { row: Split | Segment; year: number | null }) {
    const { culture, t } = useWords();
    const segment = "leader" in row ? row : null;
    const cell = (label: string, value: ReactNode) => (
        <div className="grid min-w-0 gap-0.5">
            <dt className="text-100 leading-100 font-semibold text-muted-foreground">{label}</dt>
            <dd className="truncate font-numeric text-300 leading-300 font-bold text-emphasis-foreground">{value}</dd>
        </div>
    );
    return (
        <div className="grid gap-2 rounded-xl bg-muted/60 px-3 py-2.5">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                {cell(year === null ? t.colValue : String(year), formatEuro(row.value, culture))}
                {cell(year === null ? "–" : String(year - 1), <span className="font-semibold text-muted-foreground">{formatEuro(row.value_prior, culture)}</span>)}
                {cell(t.colChange, <Signed value={row.variance} />)}
                {cell(t.colIndex, <Percent value={row.index} base={row.value_prior} />)}
            </dl>
            {segment && (
                <p className="truncate border-t border-border pt-2 text-200 leading-200 text-muted-foreground" title={segment.leader ?? undefined}>
                    {t.colLeader}: <span className="font-semibold text-foreground">{segment.leader ?? "–"}</span>
                    {segment.leader_share !== null && ` · ${formatShare(segment.leader_share, culture)}`}
                    {` · ${t.colPrice} ${formatPrice(segment.price, culture)}`}
                </p>
            )}
        </div>
    );
}

/** A list of the side panel, one line a row: the name and its amount. */
function PanelList<T extends { name: string | null }>({ rows, amount }: { rows: T[]; amount: (r: T) => ReactNode }) {
    const { t } = useWords();
    return (
        <ul className="grid">
            {rows.map((r, i) => (
                <li key={`${r.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border py-1.5 text-200 leading-200">
                    <span className="truncate text-foreground" title={r.name ?? undefined}>{r.name ?? "–"}</span>
                    <span className="text-right whitespace-nowrap">{amount(r)}</span>
                </li>
            ))}
            {rows.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{t.noRows}</li>}
        </ul>
    );
}

/** The leading importers of a row, each with its value and share. */
function ImportersList({ filters }: { filters: MarketFilters }) {
    const { culture } = useWords();
    const result = useSemanticModelQuery({ connection, query: importSuppliers.suppliersQuery("importer", filters) });
    const rows = rowsOf<Supplier>(result.data).filter((r) => (r.value ?? 0) > 0).slice(0, PANEL_ROWS);
    return waiting(result.data, "h-40") ?? <PanelList rows={rows} amount={(r) => <><span className="font-numeric font-semibold text-foreground">{formatEuro(r.value, culture)}</span><span className={`ml-2 inline-block w-12 font-numeric ${NOTE}`}>{formatShare(r.share, culture)}</span></>} />;
}

/** The products whose import value changed most in a row, each with its change. */
function MoversList({ filters }: { filters: MarketFilters }) {
    const result = useSemanticModelQuery({ connection, query: importOverview.productsQuery(filters) });
    const rows = rowsOf<Product>(result.data).slice(0, PANEL_ROWS);
    return waiting(result.data, "h-40") ?? <PanelList rows={rows} amount={(r) => <Signed value={r.variance} />} />;
}

/** The class groups or the forms of a row, each with its value and change. */
function SplitList({ kind, filters }: { kind: SplitKind; filters: MarketFilters }) {
    const { culture } = useWords();
    const result = useSemanticModelQuery({ connection, query: importOverview.splitQuery(kind, filters) });
    const rows = rowsOf<Split>(result.data).filter((r) => (r.value ?? 0) > 0).slice(0, PANEL_ROWS);
    return waiting(result.data, "h-40") ?? <PanelList rows={rows} amount={(r) => <><span className="font-numeric font-semibold text-foreground">{formatEuro(r.value, culture)}</span><span className="ml-2 inline-block w-16 text-right text-100 leading-100"><Percent value={r.index} base={r.value_prior} /></span></>} />;
}

/** The rows of each list of the side panel. */
const PANEL_ROWS = 8;

type PanelView = "importer" | "product" | "split";

/**
 * The side panel of one row of Where the market is: its figures in one block, then a switch between its leading importers, the
 * products that moved it, and its class groups, or its forms for a class group; one list at a time.
 */
function DetailPanel({ kind, row, filters, year }: { kind: Kind; row: Split | Segment; filters: MarketFilters; year: number | null }) {
    const { t } = useWords();
    const [view, setView] = useState<PanelView>("importer");
    const narrowed: MarketFilters = { ...filters, [kind]: [row.name ?? ""] };
    const other: SplitKind = kind === "classGroup" ? "form" : "classGroup";
    const labels: Record<PanelView, string> = { importer: t.kinds.importer, product: t.inside.product, split: t.split[other] };
    return (
        <>
            <PanelFigures row={row} year={year} />
            <div className="grid gap-2">
                <Switch<PanelView> label={labels[view]} value={view} onChange={setView} options={(["importer", "product", "split"] as const).map((id) => ({ id, label: labels[id] }))} />
                {view === "importer" ? <ImportersList filters={narrowed} /> : view === "product" ? <MoversList filters={narrowed} /> : <SplitList kind={other} filters={narrowed} />}
            </div>
        </>
    );
}

/**
 * Where the market is: a switch between the segments, the class groups, the forms and the countries, each row with the value of
 * the latest year as a bar, the year before as a grey mark across it, the value of both years in full, and the change with
 * the growth; for the segments also the value per unit and the leading importer from a wide screen. The rows with nothing
 * imported in the latest year in one line under the list. A tap on a row opens its side panel.
 */
function MarketCard({ filters, year }: { filters: MarketFilters; year: number | null }) {
    const { culture, t } = useWords();
    const [kind, setKind] = useState<Kind>("segment");
    const [search, setSearch] = useState("");
    const [open, setOpen] = useState<string | null>(null);
    const result = useSemanticModelQuery({ connection, query: kindQuery(kind, filters) });
    const rows = useMemo(() => rowsOf<Split | Segment>(result.data), [result.data]);
    const live = rows.filter((r) => (r.value ?? 0) > 0);
    const gone = rows.filter((r) => (r.value ?? 0) <= 0);
    const term = search.trim().toLowerCase();
    const shown = term === "" ? live : live.filter((r) => (r.name ?? "").toLowerCase().includes(term));
    const max = Math.max(1, ...live.map((r) => Math.max(r.value ?? 0, r.value_prior ?? 0)));
    const openRow = open === null ? undefined : rows.find((r) => r.name === open);
    const segment = kind === "segment";
    // Every column of numbers one width; the leader a column of words. By the width of the card: when narrow the latest
    // year and the change, on a phone under the name, then the year before, then for the segments the value per unit and the leader.
    const grid = {
        "--cols": "minmax(0,1fr) repeat(2, 7.5rem) 1rem",
        "--cols-md": "minmax(0,1fr) repeat(3, 7.5rem) 1rem",
        "--cols-xl": segment ? "minmax(0,1fr) repeat(4, 7.5rem) 10rem 1rem" : "minmax(0,1fr) repeat(3, 7.5rem) 1rem",
    } as CSSProperties;
    const GRID = "grid grid-cols-(--cols) items-center gap-x-3 gap-y-1.5 @max-md:grid-cols-[repeat(2,minmax(0,1fr))_1rem] @3xl:grid-cols-(--cols-md) @5xl:grid-cols-(--cols-xl)";
    const md = "hidden @3xl:block";
    const xl = segment ? "hidden @5xl:block" : "hidden";

    return (
        <section className={`@container ${CARD}`} aria-label={t.splitTitle}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{t.splitTitle}</h2>
                    <p className={NOTE}>{t.splitNote}</p>
                </div>
                <Switch<Kind>
                    label={t.splitTitle}
                    value={kind}
                    onChange={(next) => {
                        setKind(next);
                        setSearch("");
                    }}
                    options={KINDS.map((id) => ({ id, label: t.split[id] }))}
                />
            </div>
            {waiting(result.data, "h-72") ?? (
                <div className="flex min-h-0 flex-col gap-2 min-[1400px]:flex-1">
                    {live.length > 10 && (
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={`${t.search}: ${t.split[kind]}`}
                            aria-label={`${t.search}: ${t.split[kind]}`}
                            className="pointer-coarse:min-h-11 ml-auto w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
                        />
                    )}
                    {/* From 1400px the list fills the height that the column beside it sets and scrolls in it, so both columns end on one line. */}
                    <div className="relative min-h-0 min-[1400px]:min-h-[20rem] min-[1400px]:flex-1">
                    <ul className="max-h-[32rem] min-h-0 overflow-y-auto overscroll-contain min-[1400px]:absolute min-[1400px]:inset-0 min-[1400px]:max-h-none">
                        <li className={`${GRID} sticky top-0 z-[1] border-b border-strong-border bg-card px-1 pb-1.5 text-right text-100 leading-100 font-semibold text-muted-foreground`} style={grid}>
                            <span className="text-left @max-md:col-span-full">{t.split[kind]}</span>
                            <span>{year === null ? t.colValue : String(year)}</span>
                            <span className={md}>{year === null ? "–" : String(year - 1)}</span>
                            <span>{t.colChange}</span>
                            <span className={xl}>{t.colPrice}</span>
                            <span className={`${xl} text-left`}>{t.colLeader}</span>
                            <span />
                        </li>
                        {shown.map((r, i) => {
                            const leader = "leader" in r ? r : null;
                            return (
                                <li key={`${r.name}-${i}`}>
                                    <button
                                        type="button"
                                        onClick={() => setOpen(r.name)}
                                        aria-haspopup="dialog"
                                        style={grid}
                                        className={`pointer-coarse:min-h-11 ${GRID} w-full rounded-md border-b border-border px-1 py-2.5 text-right text-200 leading-200 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring ${r.name === open ? "bg-hover" : ""}`}
                                    >
                                        <span className="grid min-w-0 gap-1.5 text-left @max-md:col-span-full">
                                            <RowName name={r.name} kind={kind} />
                                            <YearBar value={r.value} prior={r.value_prior} max={max} />
                                        </span>
                                        <span className="font-numeric font-semibold whitespace-nowrap text-foreground">{formatEuro(r.value, culture)}</span>
                                        <span className={`${md} font-numeric whitespace-nowrap text-muted-foreground`}>{formatEuro(r.value_prior, culture)}</span>
                                        <span className="grid">
                                            <Signed value={r.variance} />
                                            <span className="text-100 leading-100"><Percent value={r.index} base={r.value_prior} /></span>
                                        </span>
                                        <span className={`${xl} font-numeric whitespace-nowrap text-foreground`}>{formatPrice(leader?.price ?? null, culture)}</span>
                                        <span className={`${xl} min-w-0 text-left`}>
                                            <span className="block truncate text-foreground" title={leader?.leader ?? undefined}>{leader?.leader ?? "–"}</span>
                                            {leader?.leader_share != null && <span className={`block font-numeric ${NOTE}`}>{formatShare(leader.leader_share, culture)}</span>}
                                        </span>
                                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                                    </button>
                                </li>
                            );
                        })}
                        {shown.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{t.noRows}</li>}
                    </ul>
                    </div>
                    {gone.length > 0 && term === "" && <p className={`px-1 pt-1 ${NOTE}`}>{t.gone(gone.map((r) => r.name ?? "–").join(", "))}</p>}
                </div>
            )}
            <SidePanel open={openRow !== undefined} title={openRow?.name ?? ""} subtitle={`${t.split[kind]}${year === null ? "" : ` · ${t.customsYear} ${year}`}`} onClose={() => setOpen(null)}>
                {openRow && <DetailPanel key={`${kind}-${openRow.name}`} kind={kind} row={openRow} filters={filters} year={year} />}
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The products that moved the market

/** One list of Products that moved the market, one line a product: the name, a short bar of its change on the scale of the card, and the change; the two years under the pointer. */
function MoverList({ title, rows, max, tone }: { title: string; rows: Product[]; max: number; tone: "good" | "bad" }) {
    const { culture, t } = useWords();
    return (
        <div className="grid content-start">
            <h3 className={`pb-1 text-100 leading-100 font-bold uppercase tracking-[0.06em] ${tone === "good" ? "text-good" : "text-bad"}`}>{title}</h3>
            <ul className="grid">
                {rows.map((r, i) => (
                    <li
                        key={`${r.name}-${i}`}
                        className="grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem] items-center gap-x-3 max-md:grid-cols-[minmax(0,1fr)_2.5rem_4.5rem] max-md:gap-x-2 border-b border-border py-1.5 text-200 leading-200"
                        title={`${r.name ?? ""}\n${formatShortEuro(r.value_prior, culture)} → ${formatShortEuro(r.value, culture)}`}
                    >
                        <span className="truncate text-foreground">{r.name ?? "–"}</span>
                        <span className="block h-1.5 rounded-full bg-muted" aria-hidden="true">
                            <span className={`block h-full rounded-full ${tone === "good" ? "bg-good" : "bg-bad"}`} style={{ width: `${(Math.abs(r.variance ?? 0) / max) * 100}%` }} />
                        </span>
                        <span className="text-right"><Signed value={r.variance} short /></span>
                    </li>
                ))}
                {rows.length === 0 && <li className="py-2 text-200 leading-200 text-muted-foreground">{t.noRows}</li>}
            </ul>
        </div>
    );
}

/** Products that moved the market: the ten products whose import value changed most, the rises and then the falls, each bar on one scale. */
function ProductsCard({ filters }: { filters: MarketFilters }) {
    const { t } = useWords();
    const result = useSemanticModelQuery({ connection, query: importOverview.productsQuery(filters) });
    const rows = rowsOf<Product>(result.data);
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.variance ?? 0)));
    const rises = rows.filter((r) => (r.variance ?? 0) > 0).sort((a, b) => (b.variance ?? 0) - (a.variance ?? 0));
    const falls = rows.filter((r) => (r.variance ?? 0) < 0).sort((a, b) => (a.variance ?? 0) - (b.variance ?? 0));
    return (
        <section className={CARD} aria-label={t.productsTitle}>
            <div>
                <h2 className={TITLE}>{t.productsTitle}</h2>
                <p className={NOTE}>{t.productsNote}</p>
            </div>
            {waiting(result.data, "h-56") ?? (
                <div className="grid gap-4">
                    <MoverList title={t.rises} rows={rises} max={max} tone="good" />
                    <MoverList title={t.falls} rows={falls} max={max} tone="bad" />
                </div>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Import → Market: what the market imports in the latest customs year against the year before (`queries/import/overview.ts`).
 * The filters of Import apply. The figures across the width; from 1400px wide under them two columns in two shares of the
 * width to three: on the left what moved the import value and under it the products that moved the market, each as tall as
 * its rows; on the right where the market is, as tall as the left column, its list scrolling in it. Below 1400px one under
 * the other.
 */
export function MarketPage() {
    const { filters } = useImport();
    const year = useCustomsYear();
    const result = useSemanticModelQuery({ connection, query: importOverview.figuresQuery(filters) });
    const f = rowsOf<Figures>(result.data)[0];
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {f ? <FiguresCard f={f} year={year} /> : waiting(result.data, "h-36")}
            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div className="flex min-w-0 flex-col gap-(--grid-gap)">
                    {f ? <BridgeCard f={f} year={year} /> : waiting(result.data, "h-56")}
                    <ProductsCard filters={filters} />
                </div>
                <MarketCard filters={filters} year={year} />
            </div>
        </div>
    );
}
