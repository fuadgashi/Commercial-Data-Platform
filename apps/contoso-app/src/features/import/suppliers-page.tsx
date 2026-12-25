import { useMemo, useState } from "react";

import { Switch } from "@/features/contoso/retailers";
import { Figure, Percent } from "@/features/contoso/profit-page";
import { useImport } from "@/hooks/import.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatEuro, formatShare, formatWhole } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, importSuppliers } from "@/queries";
import type { MarketFilters } from "@/queries/import/filters";
import type { Concentration, Supplier, SupplierKind } from "@/queries/import/suppliers";
import { CARD, NOTE, TITLE, useCustomsYear, toneOf, useWords, waiting } from "./shared";
import { Signed, Table } from "./table";

/** The badge of a status, in the colour the model's `Supplier Status Fill` reads: new and growing good, declining and stopped bad. */
const STATUS_BADGE: Record<1 | 2 | 3 | 4, string> = { 1: "bg-good/10 text-good", 2: "bg-good/10 text-good", 3: "bg-bad/10 text-bad", 4: "bg-bad/10 text-bad" };

/**
 * How concentrated the market is: the share of the ten largest importers and of the ten largest manufacturers in the import
 * value, each with the year before; for the importers the change in points, a rise in red as a more concentrated market.
 * Under each the count of importers or manufacturers of both years.
 */
function ConcentrationCard({ c, year }: { c: Concentration; year: number | null }) {
    const { culture, t } = useWords();
    const before = year === null ? "" : `${year - 1}: `;
    const points = c.importers_top_variance;
    return (
        <section className={CARD} aria-label={t.concentrationTitle}>
            <h2 className={TITLE}>{t.concentrationTitle}</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Figure
                    label={t.top10Importers}
                    value={formatShare(c.importers_top, culture)}
                    note={`${t.ofValue} · ${before}${formatShare(c.importers_top_prior, culture)} · ${t.importersCount(formatWhole(c.importers, culture))} (${before}${formatWhole(c.importers_prior, culture)})`}
                    tip={t.tipTop10}
                >
                    {points !== null && <span className={`font-numeric font-semibold whitespace-nowrap ${toneOf(points, "bad")}`}>{points > 0 ? "+" : ""}{formatShare(points, culture)}</span>}
                </Figure>
                <Figure
                    label={t.top10Manufacturers}
                    value={formatShare(c.manufacturers_top, culture)}
                    note={`${t.ofValue} · ${before}${formatShare(c.manufacturers_top_prior, culture)} · ${t.manufacturers(formatWhole(c.manufacturers, culture))} (${before}${formatWhole(c.manufacturers_prior, culture)})`}
                    tip={t.tipTop10}
                    end
                />
            </div>
        </section>
    );
}

type Chip = "all" | 1 | 2 | 3 | 4;

/**
 * Who imports and who makes it: a switch between the importers and the manufacturers, one row for each of either year,
 * the largest first: its status as a badge in the model's words with a symbol that reads without colour, the value of the
 * latest year over a bar on the scale of the largest, the year before in grey, the change with the growth under it, its
 * share of the latest year and its quantity in grey. The chips of the statuses, each with its count; a
 * search by name; every head of numbers sorts.
 */
function SuppliersCard({ filters, year }: { filters: MarketFilters; year: number | null }) {
    const { culture, t } = useWords();
    const [kind, setKind] = useState<SupplierKind>("importer");
    const [chip, setChip] = useState<Chip>("all");
    const result = useSemanticModelQuery({ connection, query: importSuppliers.suppliersQuery(kind, filters) });
    const rows = useMemo(() => rowsOf<Supplier>(result.data), [result.data]);
    const shown = chip === "all" ? rows : rows.filter((r) => r.status === chip);
    const count = (c: Chip) => (c === "all" ? rows.length : rows.filter((r) => r.status === c).length);
    const largest = Math.max(1, ...rows.map((r) => r.value ?? 0));
    const chips = (["all", 1, 2, 3, 4] as const).map((id) => ({ id: String(id), label: t.status[id], count: formatWhole(count(id), culture) }));

    return (
        <section className={CARD} aria-label={t.suppliersTitle}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{t.suppliersTitle}</h2>
                    <p className={NOTE}>{t.suppliersNote}</p>
                </div>
                <Switch<SupplierKind>
                    label={t.suppliersTitle}
                    value={kind}
                    onChange={(next) => {
                        setKind(next);
                        setChip("all");
                    }}
                    options={(["importer", "manufacturer"] as const).map((id) => ({ id, label: t.kinds[id] }))}
                />
            </div>
            {waiting(result.data, "h-72") ?? (
                <Table<Supplier>
                    key={kind}
                    rows={shown}
                    nameLabel={t.column[kind]}
                    searchLabel={t.column[kind]}
                    sort={{ key: "value", descending: true }}
                    top={<Switch<string> label={t.colStatus} value={String(chip)} onChange={(v) => setChip(v === "all" ? "all" : (Number(v) as 1 | 2 | 3 | 4))} options={chips} />}
                    columns={[
                        {
                            key: "status_text",
                            label: t.colStatus,
                            tip: t.tipStatus,
                            text: true,
                            render: (r) => <span className={`inline-block rounded-full px-2 py-0.5 font-sans text-100 leading-100 font-semibold ${r.status ? STATUS_BADGE[r.status] : "bg-muted text-muted-foreground"}`}>{r.status_text ?? "–"}</span>,
                        },
                        {
                            key: "value",
                            label: year === null ? t.colValue : String(year),
                            render: (r) => (
                                <span className="grid gap-1">
                                    <span className="font-semibold">{formatEuro(r.value, culture)}</span>
                                    <span className="block h-1 rounded-full bg-muted" aria-hidden="true">
                                        <span className="ml-auto block h-full rounded-full bg-this-year" style={{ width: `${(Math.max(0, r.value ?? 0) / largest) * 100}%` }} />
                                    </span>
                                </span>
                            ),
                        },
                        { key: "value_prior", label: year === null ? "–" : String(year - 1), render: (r) => <span className="text-muted-foreground">{formatEuro(r.value_prior, culture)}</span>, wide: true },
                        {
                            key: "variance",
                            label: t.colChange,
                            render: (r) => (
                                <span className="grid">
                                    <Signed value={r.variance} />
                                    <span className="text-100 leading-100"><Percent value={r.index} base={r.value_prior} /></span>
                                </span>
                            ),
                            wide: true,
                        },
                        { key: "share", label: t.colShare, render: (r) => formatShare(r.share, culture), wide: true },
                        { key: "packs", label: t.colQuantity, render: (r) => <span className="text-muted-foreground">{formatWhole(r.packs, culture)}</span>, wide: true },
                    ]}
                />
            )}
        </section>
    );
}

/**
 * Import → Importers: who imports and who makes what the market imports, and what happened to each
 * (`queries/import/suppliers.ts`). The filters of Import apply. The concentration across the width, the table under it.
 */
export function SuppliersPage() {
    const { filters } = useImport();
    const year = useCustomsYear();
    const result = useSemanticModelQuery({ connection, query: importSuppliers.concentrationQuery(filters) });
    const c = rowsOf<Concentration>(result.data)[0];
    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {c ? <ConcentrationCard c={c} year={year} /> : waiting(result.data, "h-36")}
            <SuppliersCard filters={filters} year={year} />
        </div>
    );
}
