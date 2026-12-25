import { useState } from "react";

import { SidePanel } from "@/features/contoso/partners-page";
import { Switch } from "@/features/contoso/retailers";
import { Figure, Percent } from "@/features/contoso/profit-page";
import { useImport } from "@/hooks/import.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatPrice, formatShare, formatWhole } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, importOurs } from "@/queries";
import type { MarketFilters } from "@/queries/import/filters";
import type { Figures, Inside, InsideKind, Market } from "@/queries/import/ours";
import { CARD, NOTE, TITLE, useCustomsYear, useWords, waiting } from "./shared";
import { Table } from "./table";

/**
 * Contoso's share in the customs year in bold, and under it the share expected this year as a pill: green with ▲ when it
 * is higher, red with ▼ when it is lower, grey when it is the same; no pill without an expected share.
 */
function Shares({ share, expected }: { share: number | null; expected: number | null }) {
    const { culture, t } = useWords();
    const pill = expected === null || share === null || expected === share ? "bg-muted text-muted-foreground" : expected > share ? "bg-good/10 text-good" : "bg-bad/10 text-bad";
    const arrow = expected === null || share === null || expected === share ? "" : expected > share ? "▲ " : "▼ ";
    return (
        <span className="grid justify-items-end gap-1">
            <span className="font-semibold text-foreground">{formatShare(share, culture)}</span>
            {expected !== null && (
                <span className={`rounded-full px-1.5 py-0.5 text-100 leading-100 font-semibold whitespace-nowrap ${pill}`}>
                    {arrow}{formatShare(expected, culture)} {t.expectedShort}
                </span>
            )}
        </span>
    );
}

/**
 * Contoso in its markets: Contoso's share of the markets of its families in the latest customs year and expected
 * for this year, its sell-out on each, the units imported into the markets with their change, and the importers there.
 * When the form, the country or the importer is filtered, a note says that the share then sets the whole sell-out
 * against those imports only.
 */
function FiguresCard({ f, year, narrowed }: { f: Figures; year: number | null; narrowed: boolean }) {
    const { culture, t } = useWords();
    return (
        <section className={CARD} aria-label={t.oursTitle}>
            <h2 className={TITLE}>{t.oursTitle}</h2>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <Figure label={year === null ? t.share : `${t.share} ${year}`} value={formatShare(f.share, culture)} note={`${t.sellOut}: ${formatWhole(f.sell_out, culture)}`} tip={t.tipShare} />
                <Figure label={t.shareExpected} value={formatShare(f.share_expected, culture)} note={`${t.sellOut}: ${formatWhole(f.sell_out_expected, culture)} ${t.expected}`} tip={t.tipShareExpected} end />
                <Figure label={t.imports} value={formatWhole(f.imports, culture)} note={`${formatPrice(f.price, culture)} ${t.perUnit}`} tip={t.tipImports}>
                    <Percent value={f.imports_index} base={f.imports_prior} />
                </Figure>
                <Figure label={t.marketImporters} value={formatWhole(f.importers, culture)} note={t.tipImporters} end />
            </div>
            {narrowed && <p className={`rounded-lg border-l-[3px] border-strong-border bg-muted/40 px-2.5 py-1.5 ${NOTE}`}>{t.narrowNote}</p>}
        </section>
    );
}

/**
 * Inside one market, in the side panel: a switch between its manufacturers and its products, one line each with a thin bar
 * of the units imported, the units and the value per unit in grey; the list scrolls under its heads.
 */
function InsidePanel({ market, filters }: { market: string; filters: MarketFilters }) {
    const { culture, t } = useWords();
    const [kind, setKind] = useState<InsideKind>("manufacturer");
    const result = useSemanticModelQuery({ connection, query: importOurs.insideQuery(market, kind, filters) });
    const rows = rowsOf<Inside>(result.data);
    const max = Math.max(1, ...rows.map((r) => r.packs ?? 0));
    const GRID = "grid grid-cols-[minmax(0,1fr)_3.5rem_5rem_4.5rem] items-center gap-x-2.5";
    return (
        <div className="grid gap-3">
            <Switch<InsideKind> label={t.inside[kind]} value={kind} onChange={setKind} options={(["manufacturer", "product"] as const).map((id) => ({ id, label: t.inside[id] }))} />
            {waiting(result.data, "h-48") ?? (
                <ul className="max-h-[22rem] overflow-y-auto overscroll-contain rounded-lg border border-border">
                    <li className={`${GRID} sticky top-0 z-[1] border-b border-strong-border bg-card px-2.5 py-1.5 text-right text-100 leading-100 font-semibold text-muted-foreground`}>
                        <span className="text-left">{t.inside[kind]}</span>
                        <span />
                        <span>{t.colImports}</span>
                        <span>{t.colPrice}</span>
                    </li>
                    {rows.map((r, i) => (
                        <li key={`${r.name}-${i}`} className={`${GRID} border-b border-border px-2.5 py-1.5 text-right text-200 leading-200 last:border-b-0`}>
                            <span className="truncate text-left text-foreground" title={r.name ?? undefined}>{r.name ?? "–"}</span>
                            <span className="block h-1 rounded-full bg-muted" aria-hidden="true">
                                <span className="block h-full rounded-full bg-last-year" style={{ width: `${(Math.max(0, r.packs ?? 0) / max) * 100}%` }} />
                            </span>
                            <span className="font-numeric font-semibold text-foreground">{formatWhole(r.packs, culture)}</span>
                            <span className="font-numeric text-muted-foreground">{formatPrice(r.price, culture)}</span>
                        </li>
                    ))}
                    {rows.length === 0 && <li className="px-2.5 py-3 text-200 leading-200 text-muted-foreground">{t.noRows}</li>}
                </ul>
            )}
        </div>
    );
}

/**
 * Market by market: one row for each market of Contoso's families, the largest first: the units imported with their
 * growth under them, the value per unit and the importers in grey, Contoso's sell-out, and its share in the customs year
 * with the share expected this year after an arrow. A search by market; every head sorts; a tap on a market opens who
 * supplies it.
 */
function MarketsCard({ filters, year }: { filters: MarketFilters; year: number | null }) {
    const { culture, t } = useWords();
    const [open, setOpen] = useState<string | null>(null);
    const result = useSemanticModelQuery({ connection, query: importOurs.marketsQuery(filters) });
    const rows = rowsOf<Market>(result.data);
    return (
        <section className={CARD} aria-label={t.marketsTitle}>
            <div>
                <h2 className={TITLE}>{t.marketsTitle}</h2>
                <p className={NOTE}>{t.marketsNote}</p>
            </div>
            {waiting(result.data, "h-72") ?? (
                <Table<Market>
                    rows={rows}
                    nameLabel={t.colMarket}
                    searchLabel={t.colMarket}
                    sort={{ key: "imports", descending: true }}
                    onRow={(r) => setOpen(r.name)}
                    columns={[
                        {
                            key: "imports",
                            label: t.colImports,
                            tip: t.tipImports,
                            render: (r) => (
                                <span className="grid">
                                    <span className="font-semibold">{formatWhole(r.imports, culture)}</span>
                                    <span className="text-100 leading-100"><Percent value={r.imports_index} base={r.imports_prior} /></span>
                                </span>
                            ),
                        },
                        { key: "price", label: t.colPrice, tip: t.tipPrice, render: (r) => <span className="text-muted-foreground">{formatPrice(r.price, culture)}</span>, wide: true },
                        { key: "importers", label: t.colImporters, render: (r) => <span className="text-muted-foreground">{formatWhole(r.importers, culture)}</span>, wide: true },
                        { key: "sell_out", label: t.colSellOut, tip: t.tipSellOut, render: (r) => formatWhole(r.sell_out, culture), wide: true },
                        { key: "share", label: year === null ? t.colShare : `${t.colShare} ${year}`, tip: `${t.tipShare} ${t.tipShareExpected}`, render: (r) => <Shares share={r.share} expected={r.share_expected} /> },
                    ]}
                />
            )}
            <SidePanel open={open !== null} title={open ?? ""} subtitle={year === null ? undefined : `${t.customsYear} ${year}`} onClose={() => setOpen(null)}>
                {open !== null && <InsidePanel key={open} market={open} filters={filters} />}
            </SidePanel>
        </section>
    );
}

/**
 * Import → Our markets: Contoso's share of the markets of its own families (`queries/import/ours.ts`). The filters
 * of Import apply. The figures across the width, the markets under them.
 */
export function OursPage() {
    const { filters } = useImport();
    const year = useCustomsYear();
    const result = useSemanticModelQuery({ connection, query: importOurs.figuresQuery(filters) });
    const f = rowsOf<Figures>(result.data)[0];
    const narrowed = filters.form.length + filters.country.length + filters.importer.length > 0;
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {f ? <FiguresCard f={f} year={year} narrowed={narrowed} /> : waiting(result.data, "h-36")}
            <MarketsCard filters={filters} year={year} />
        </div>
    );
}
