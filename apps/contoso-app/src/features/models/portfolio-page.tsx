import { useMemo, useState } from "react";

import { Table } from "@/features/import/table";
import { Switch } from "@/features/contoso/retailers";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatChange, formatEuro, formatOneDecimal, formatShare, formatWhole } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, modelsPortfolio } from "@/queries";
import type { Axes, Product, Quadrant } from "@/queries/models/portfolio";
import { Scatter, type Point } from "./scatter";
import { CARD, NOTE, STRENGTH, TITLE, useWords, waiting } from "./shared";

type Sort = 1 | 2 | 3 | 4;

/** The quadrants from the strongest: Star, Cash Cow, Question Mark, Dog, by the model's numbers. */
const ORDER: Sort[] = [2, 1, 3, 4];
const rank = (q: Sort) => ORDER.indexOf(q);

/**
 * The relative share as "1,8×" beside a short track with a mark at 1×, the average product of the family: the bar runs
 * right above the average and left below it, on a log scale of one decade each way, as the matrix reads it.
 */
function RelShare({ value }: { value: number | null }) {
    const { culture, t } = useWords();
    if (value === null || value <= 0) return <span className="text-muted-foreground">–</span>;
    const reach = Math.min(1, Math.abs(Math.log10(value))) * 50;
    const above = value >= 1;
    const text = `${formatOneDecimal(value, culture)}×`;
    return (
        <span className="inline-flex items-center justify-end gap-2" title={t.timesAverage(text)}>
            <span className="relative h-1.5 w-12 shrink-0 rounded-full bg-muted" aria-hidden="true">
                <span
                    className={`absolute inset-y-0 rounded-full ${above ? "bg-this-year" : "bg-last-year"}`}
                    style={{ [above ? "left" : "right"]: "50%", width: `${reach}%`, minWidth: 2 }}
                />
                <span className="absolute -inset-y-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-muted-foreground" />
            </span>
            <span className="w-10 text-right font-numeric font-semibold text-foreground">{text}</span>
        </span>
    );
}

/** The growth as the change it is: above 0% green, below red, as the model's change reads. */
function Growth({ value }: { value: number | null }) {
    const { culture } = useWords();
    if (value === null) return <span className="text-muted-foreground">–</span>;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-good" : "text-bad";
    return <span className={`font-numeric font-semibold whitespace-nowrap ${tone}`}>{formatChange(value, culture)}</span>;
}

/**
 * The portfolio: the four quadrants from the strongest, each a tile in its colour with its name in the model's words, how it
 * is counted in a box under the pointer, its products, its sales this year with last year's under them, and its part of
 * the sales on the matrix. A tap picks the quadrant for the matrix and the table; a second tap lets it go.
 */
function QuadrantsCard({ quadrants, picked, onPick }: { quadrants: Quadrant[]; picked: Sort | null; onPick: (q: Sort | null) => void }) {
    const { culture, t } = useWords();
    const sorted = [...quadrants].sort((a, b) => rank(a.sort) - rank(b.sort));
    return (
        <section className={CARD} aria-label={t.quadrantsTitle}>
            <div>
                <h2 className={TITLE}>{t.quadrantsTitle}</h2>
                <p className={NOTE}>{t.quadrantsNote}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {sorted.map((q) => {
                    const on = picked === q.sort;
                    return (
                        <button
                            key={q.sort}
                            type="button"
                            aria-pressed={on}
                            title={t.quadrantTip[q.sort]}
                            onClick={() => onPick(on ? null : q.sort)}
                            className={`grid min-w-0 content-start gap-1 rounded-xl border-2 px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "border-emphasis-foreground bg-muted" : "border-transparent bg-muted/60 hover:bg-muted"} ${picked !== null && !on ? "opacity-60" : ""}`}
                        >
                            <span className="flex items-center gap-2 text-200 leading-200 font-semibold text-foreground">
                                <span className={`size-2.5 shrink-0 rounded-full ${STRENGTH[rank(q.sort)].bg}`} aria-hidden="true" />
                                <span className="truncate">{q.quadrant}</span>
                            </span>
                            <span className="font-numeric text-400 leading-400 font-bold text-emphasis-foreground">{formatEuro(q.sales, culture)}</span>
                            <span className={`font-numeric ${NOTE}`}>{t.colPrior}: {formatEuro(q.prior, culture)}</span>
                            <span className={`font-numeric ${NOTE}`}>{t.products(formatWhole(q.products, culture))} · {formatShare(q.share, culture)} {t.ofSales}</span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}

/**
 * The window of the matrix: the model's axes, or with a quadrant picked the span of its products with a margin, inside the
 * model's axes, so the picked products spread across the chart.
 */
function frame(products: Product[], axes: Axes, zoom: boolean) {
    const full = { x: { min: axes.share_min, max: axes.share_max }, y: { min: axes.growth_min, max: axes.growth_max } };
    if (!zoom || products.length === 0) return full;
    const xs = products.map((p) => p.share as number);
    const ys = products.map((p) => p.growth_axis as number);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const margin = Math.max(y1 - y0, 0.4) * 0.15;
    return {
        x: { min: Math.max(axes.share_min, x0 / 1.6), max: Math.min(axes.share_max, x1 * 1.6) },
        y: { min: Math.max(axes.growth_min, y0 - margin), max: Math.min(axes.growth_max, y1 + margin) },
    };
}

/** The marks of a log axis: 1, 2 and 5 of each decade in the window, or only the decades when that makes more than nine. */
function logTicks(min: number, max: number): number[] {
    const all: number[] = [];
    for (let k = Math.floor(Math.log10(min)); k <= Math.ceil(Math.log10(max)); k++) {
        for (const m of [1, 2, 5]) {
            const v = Number((m * 10 ** k).toPrecision(1));
            if (v >= min && v <= max) all.push(v);
        }
    }
    const decades = all.filter((v) => Number(v.toPrecision(1)) === 10 ** Math.round(Math.log10(v)));
    return all.length > 9 && decades.length >= 2 ? decades : all;
}

/** The marks of the growth axis, at the smallest of 10%, 20%, 25%, 50% and 100% that gives at most six steps. */
function linearTicks(min: number, max: number): number[] {
    const step = [0.1, 0.2, 0.25, 0.5, 1].find((s) => (max - min) / s <= 6) ?? 1;
    const ticks: number[] = [];
    for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
    return ticks;
}

/**
 * The matrix: each product on the matrix as a bubble in its quadrant's colour, sized by its sales, its relative share on a
 * logarithmic axis that spans the model's decades around 1, and its growth on the model's axis from -100% to +300%, a
 * growth above the top drawn on the edge. Dashed lines at the average (1) and at no change (0%). With a quadrant picked,
 * the axes close in on its products and the others in the window fade. The chart fills the height of its card. The box
 * under the pointer reads the real growth.
 */
function MatrixCard({ products, axes, picked }: { products: Product[]; axes: Axes; picked: Sort | null }) {
    const { culture, t } = useWords();
    const top = Math.max(1, ...products.map((p) => p.sales ?? 0));
    const placed = products.filter((p) => p.share !== null && p.share > 0 && p.growth_axis !== null);
    const view = frame(placed.filter((p) => picked === null || p.quadrant === picked), axes, picked !== null);
    const inView = (p: Product) => (p.share as number) >= view.x.min && (p.share as number) <= view.x.max && (p.growth_axis as number) >= view.y.min && (p.growth_axis as number) <= view.y.max;
    const points: Point[] = placed
        .filter((p) => picked === null || inView(p))
        .map((p) => ({
            key: p.item_no,
            x: p.share as number,
            y: p.growth_axis as number,
            size: Math.sqrt(Math.max(0, p.sales ?? 0) / top),
            fill: STRENGTH[rank(p.quadrant)].fill,
            faded: picked !== null && p.quadrant !== picked,
            lines: [p.name ?? "–", p.family ?? "", `${t.colSales}: ${formatEuro(p.sales, culture)}`, `${t.axisShare}: ${formatOneDecimal(p.share, culture)}`, `${t.axisGrowth}: ${formatChange(p.growth, culture)}`],
        }));
    const xTicks = logTicks(view.x.min, view.x.max).map((value) => ({ value, label: value >= 1 ? formatWhole(value, culture) : String(value).replace(".", culture.startsWith("en") ? "." : ",") }));
    const yTicks = linearTicks(view.y.min, view.y.max).map((value) => ({ value, label: formatShare(value, culture).replace(/[.,]0(?=\s?%)/, "") }));
    const within = (axis: "x" | "y", v: number) => v >= view[axis].min && v <= view[axis].max;
    return (
        <section className={CARD} aria-label={t.matrixTitle}>
            <div>
                <h2 className={TITLE}>{t.matrixTitle}</h2>
                <p className={NOTE}>{t.matrixNote}</p>
            </div>
            <Scatter
                points={points}
                label={t.matrixTitle}
                x={{ min: view.x.min, max: view.x.max, log: true, ticks: xTicks, title: t.axisShare }}
                y={{ min: view.y.min, max: view.y.max, ticks: yTicks, title: t.axisGrowth }}
                lines={[
                    { axis: "x" as const, value: 1, label: t.average },
                    { axis: "y" as const, value: 0, label: t.noGrowth },
                ].filter((l) => within(l.axis, l.value))}
            />
        </section>
    );
}

/**
 * Products on the matrix: one row for each product on the matrix, the largest sales first: its quadrant as a dot in its
 * colour before the name, its product family under the name, its sales this year with last year's under them, its growth
 * and its relative share. The chips of the quadrants, the same pick as the tiles; a search by name; every head of numbers
 * sorts.
 */
function ProductsCard({ products, quadrants, picked, onPick }: { products: Product[]; quadrants: Quadrant[]; picked: Sort | null; onPick: (q: Sort | null) => void }) {
    const { culture, t } = useWords();
    const names = new Map(quadrants.map((q) => [q.sort, q.quadrant]));
    const shown = picked === null ? products : products.filter((p) => p.quadrant === picked);
    const chips = [
        { id: "all", label: t.all, count: formatWhole(products.length, culture) },
        ...ORDER.map((q) => ({ id: String(q), label: names.get(q) ?? String(q), count: formatWhole(products.filter((p) => p.quadrant === q).length, culture) })),
    ];
    return (
        <section className={CARD} aria-label={t.tableTitle}>
            <div>
                <h2 className={TITLE}>{t.tableTitle}</h2>
                <p className={NOTE}>{t.tableNote}</p>
            </div>
            <Table<Product>
                rows={shown}
                nameLabel={t.colProduct}
                searchLabel={t.colProduct}
                sort={{ key: "sales", descending: true }}
                top={<Switch<string> label={t.colQuadrant} value={picked === null ? "all" : String(picked)} onChange={(v) => onPick(v === "all" ? null : (Number(v) as Sort))} options={chips} />}
                lead={(p) => (
                    <span className={`size-2.5 shrink-0 rounded-full ${STRENGTH[rank(p.quadrant)].bg}`} title={names.get(p.quadrant) ?? undefined}>
                        <span className="sr-only">{names.get(p.quadrant)}</span>
                    </span>
                )}
                sub={(p) => <span title={p.family ?? undefined}>{p.family ?? "–"}</span>}
                columns={[
                    {
                        key: "sales",
                        label: t.colSales,
                        width: "7.5rem",
                        render: (p) => (
                            <span className="grid">
                                <span className="font-semibold">{formatEuro(p.sales, culture)}</span>
                                <span className={NOTE} title={t.colPrior}>{formatEuro(p.prior, culture)}</span>
                            </span>
                        ),
                    },
                    { key: "growth", label: t.colGrowth, tip: t.tipGrowth, width: "5.5rem", render: (p) => <Growth value={p.growth} /> },
                    { key: "share", label: t.colShare, tip: t.tipShare, width: "7.5rem", render: (p) => <RelShare value={p.share} />, wide: true },
                ]}
            />
        </section>
    );
}

/**
 * Models → The portfolio: the BCG matrix by product (`queries/models/portfolio.ts`): Contoso's own sales this year to date
 * against the same days last year, with the filters of Contoso and no period. From 1400px wide the quadrants stand
 * across the width, then the matrix beside the products, in two shares of the width to three; below, one under the other.
 */
export function PortfolioPage() {
    const { filters } = useContoso();
    const [picked, setPicked] = useState<Sort | null>(null);
    const quadrantsResult = useSemanticModelQuery({ connection, query: modelsPortfolio.quadrantsQuery(filters) });
    const axesResult = useSemanticModelQuery({ connection, query: modelsPortfolio.axesQuery(filters) });
    const productsResult = useSemanticModelQuery({ connection, query: modelsPortfolio.productsQuery(filters) });
    const quadrants = useMemo(() => rowsOf<Quadrant>(quadrantsResult.data), [quadrantsResult.data]);
    const products = useMemo(() => rowsOf<Product>(productsResult.data), [productsResult.data]);
    const axes = rowsOf<Axes>(axesResult.data)[0];
    const wait = waiting(productsResult.data, "h-96") ?? waiting(axesResult.data, "h-96");

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            {waiting(quadrantsResult.data, "h-36") ?? <QuadrantsCard quadrants={quadrants} picked={picked} onPick={setPicked} />}
            {wait ?? (
                <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    {axes && <MatrixCard products={products} axes={axes} picked={picked} />}
                    <ProductsCard products={products} quadrants={quadrants} picked={picked} onPick={setPicked} />
                </div>
            )}
        </div>
    );
}
