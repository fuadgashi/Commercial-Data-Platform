import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { SidePanel } from "@/features/contoso/partners-page";
import { PeriodBar } from "@/features/contoso/period-picker";
import { Switch } from "@/features/contoso/retailers";
import { Calculation, Figure, OpenTitle, PanelTop, Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatEuro, formatMonth, formatMonthLetter, formatShare, formatShortEuro, formatWhole, toModelDate } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, investmentPromotions } from "@/queries";
import type { Distributor, Figures, Month, Row, RowKind, Step } from "@/queries/investment/promotions";
import { filtersItems, type Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";
import { CARD, NOTE, periodText, TITLE, useWords, waiting } from "./shared";

/** A difference of the paid discount from the calculated one: red when more was paid, green when less, as the model's colour reads it. */
function Gap({ value, large }: { value: number | null; large?: boolean }) {
    const { culture } = useWords();
    if (value === null) return <span className="text-muted-foreground">–</span>;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-bad" : "text-good";
    return <span className={`font-numeric font-semibold whitespace-nowrap ${large ? "text-400 leading-400 font-bold" : ""} ${tone}`}>{value > 0 ? "+" : ""}{formatEuro(value, culture)}</span>;
}

// ---------------------------------------------------------------------------------------------
// The figures and their side panel

/**
 * The side panel of the promotions, here and on Overview: the difference large with its change, how the two are
 * counted, and the calculation line by line against the same days last year, the paid discount less the calculated one.
 * Under a filter on the products the paid lines are a dash.
 */
export function PromotionsPanelBody({ f, products }: { f: Figures; products: boolean }) {
    const { culture, t } = useWords();
    const euro = (v: number | null) => formatEuro(v, culture);
    const cost = (value: number | null, base: number | null) => <Percent value={value} base={base} rise="bad" />;
    const grow = (value: number | null, base: number | null) => <Percent value={value} base={base} />;
    const gap = products ? null : f.variance;
    return (
        <>
            <PanelTop value={gap === null ? euro(f.calculated) : `${gap > 0 ? "+" : ""}${euro(gap)}`} change={gap === null ? grow(f.calculated_index, f.calculated_prior) : cost(f.index, f.calculated)} how={t.howPromotions} />
            <Calculation
                lines={[
                    { label: t.promotedSales, value: euro(f.sales), prior: euro(f.sales_prior), change: grow(f.sales_index, f.sales_prior) },
                    { label: `${t.paid} · ${t.rate} ${formatShare(f.paid_rate, culture)}`, value: products ? "–" : euro(f.paid), prior: products ? "–" : euro(f.paid_prior), change: products ? null : cost(f.paid_index, f.paid_prior) },
                    { label: `${t.calculated} · ${t.rate} ${formatShare(f.rate, culture)}`, sign: products ? undefined : "−", value: euro(f.calculated), prior: euro(f.calculated_prior), change: grow(f.calculated_index, f.calculated_prior) },
                    ...(products ? [] : [{ label: t.gap, sign: "=" as const, value: `${(f.variance ?? 0) > 0 ? "+" : ""}${euro(f.variance)}`, prior: euro(f.variance_prior), change: null }]),
                ]}
            />
        </>
    );
}

/**
 * The figures of the period: the promoted sell-out with its share of the sell-out of the promotions' days, the discount
 * the steps give with its rate, the discount the credit notes pay with its rate, and the difference with its change and
 * the sentence that says which way. Under a filter on the products the paid discount and the difference are a dash, as a
 * credit note carries no product. A tap opens the side panel.
 */
function FiguresCard({ f, products, period }: { f: Figures; products: boolean; period: Period }) {
    const { culture, t } = useWords();
    const { privilege } = useViewer();
    const [open, setOpen] = useState(false);
    const euro = (v: number | null) => formatEuro(v, culture);
    const gap = products ? null : f.variance;
    const said = gap === null ? null : gap > 0 ? t.paidMore : gap < 0 ? t.paidLess : t.paidSame;
    const onOpen = () => setOpen(true);
    const notes = [products && t.promotionsItem, privilege === "SalesMarketing" && !products && t.promotionsRole].filter(Boolean) as string[];

    return (
        <section className={`relative ${CARD}`} aria-label={t.promotionsTitle}>
            <OpenTitle title={t.promotionsTitle} onOpen={onOpen} />
            <div className="grid grid-cols-2 content-start gap-2.5 sm:grid-cols-4">
                <Figure label={t.promotedSales} value={euro(f.sales)} note={`${formatShare(f.sales_share, culture)} ${t.ofPromotionDays}`} tip={t.tipPromotedSales} onOpen={onOpen} />
                <Figure label={t.calculated} value={euro(f.calculated)} note={`${t.rate}: ${formatShare(f.rate, culture)}`} tip={t.tipCalculated} end onOpen={onOpen} />
                <Figure label={t.paid} value={products ? "–" : euro(f.paid)} note={products ? t.promotionsItem : `${t.rate}: ${formatShare(f.paid_rate, culture)}`} tip={t.tipPaid} onOpen={onOpen} />
                <Figure label={t.gap} value={gap === null ? "–" : `${gap > 0 ? "+" : ""}${euro(gap)}`} note={said ?? ""} tip={t.tipGap} end onOpen={onOpen}>
                    {gap !== null && <Percent value={f.index} base={f.calculated} rise="bad" />}
                </Figure>
            </div>
            {notes.map((n) => <p key={n} className={`rounded-lg border-l-[3px] border-strong-border bg-muted/40 px-2.5 py-1.5 ${NOTE}`}>{n}</p>)}
            <SidePanel open={open} title={t.promotionsTitle} subtitle={periodText(period, culture)} onClose={() => setOpen(false)}>
                <PromotionsPanelBody f={f} products={products} />
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The months

/**
 * Calculated and paid by month: the months of this year to today, the calculated discount and the paid one as two
 * columns side by side on one scale, the calculated in the plan's colour and the paid in this year's, each month's
 * difference in its colour under its columns. A tile over the chart shows one month, its two discounts and the difference
 * with its change: the last month with figures by default, or the month under the pointer, the tap or, once the chart has
 * the focus, the arrow keys. A month without figures says so.
 */
function MonthsCard({ filters, products }: { filters: Filters; products: boolean }) {
    const { culture, t } = useWords();
    const [at, setAt] = useState<number | null>(null);
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.monthsQuery(filters) });
    const today = new Date();
    const year = today.getFullYear();
    const count = today.getMonth() + 1;
    const byKey = new Map(rowsOf<Month>(result.data).map((m) => [m.year_month_key, m]));
    const months = Array.from({ length: count }, (_, i) => byKey.get(year * 100 + i + 1) ?? { year_month_key: year * 100 + i + 1, calculated: null, paid: null, variance: null, index: null });
    const paidOf = (q: Month) => (products ? null : q.paid);
    const has = (q: Month) => q.calculated !== null || paidOf(q) !== null;
    const lastWith = months.reduce((last, q, i) => (has(q) ? i : last), count - 1);
    const shown = at ?? lastWith;
    const m = months[shown];
    const name = (i: number) => formatMonth(new Date(year, i, 1), culture);
    const letter = (i: number) => formatMonthLetter(new Date(year, i, 1), culture);
    const top = Math.max(1, ...months.flatMap((q) => [q.calculated ?? 0, paidOf(q) ?? 0]));
    const height = (v: number | null) => `${(Math.max(0, v ?? 0) / top) * 100}%`;
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt(Math.min(count - 1, Math.max(0, shown + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const legend = (tone: string, label: string) => <span className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-[2px] ${tone}`} aria-hidden="true" />{label}</span>;
    const value = (label: string, tone: string, v: ReactNode) => (
        <p className="grid gap-0.5">
            <span className={`flex items-center gap-1.5 ${NOTE}`}>{tone && <span className={`size-2 rounded-[2px] ${tone}`} aria-hidden="true" />}{label}</span>
            <span className="font-numeric text-300 leading-300 font-bold text-emphasis-foreground">{v}</span>
        </p>
    );

    return (
        <section className={`@container ${CARD}`} aria-label={t.promotionMonthsTitle}>
            <div>
                <h2 className={TITLE}>{t.promotionMonthsTitle}</h2>
                <p className={NOTE}>{t.promotionMonthsNote}</p>
            </div>
            {waiting(result.data, "h-64") ?? (
                <>
                    <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-muted/60 px-3 py-2" aria-live="polite">
                        <p className="col-span-3 text-100 leading-100 font-semibold text-muted-foreground">{name(shown)} {year}</p>
                        {has(m) ? (
                            <>
                                {value(t.calculated, "bg-plan", formatEuro(m.calculated, culture))}
                                {value(t.paid, products ? "" : "bg-this-year", products ? "–" : formatEuro(m.paid, culture))}
                                <p className="grid gap-0.5">
                                    <span className={NOTE}>{t.gap}</span>
                                    <span className="flex flex-wrap items-baseline gap-x-1.5 text-300 leading-300">
                                        <Gap value={products ? null : m.variance} />
                                        {!products && <span className="text-100 leading-100"><Percent value={m.index} base={m.calculated} rise="bad" /></span>}
                                    </span>
                                </p>
                            </>
                        ) : (
                            <p className={`col-span-3 py-1.5 ${NOTE}`}>{t.noMonthData}</p>
                        )}
                    </div>
                    <div
                        tabIndex={0}
                        role="img"
                        aria-label={months.map((q, i) => `${name(i)}: ${t.calculated} ${formatEuro(q.calculated, culture)}, ${t.paid} ${formatEuro(paidOf(q), culture)}`).join(". ")}
                        onKeyDown={onKey}
                        onBlur={() => setAt(null)}
                        onMouseLeave={() => setAt(null)}
                        className="grid grid-cols-[3.75rem_minmax(0,1fr)] grid-rows-[13rem_auto_auto] gap-x-2 gap-y-1.5 rounded-md text-[0.6875rem] leading-none text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <span className="flex flex-col justify-between text-right font-numeric">
                            <span>{formatShortEuro(top, culture)}</span>
                            <span>{formatShortEuro(top / 2, culture)}</span>
                            <span>{formatShortEuro(0, culture)}</span>
                        </span>
                        <span className="relative block border-b border-strong-border bg-[linear-gradient(to_bottom,var(--color-border)_1px,transparent_1px)] bg-[length:100%_50%]">
                            <span className="absolute inset-0 flex">
                                {months.map((q, i) => (
                                    <span key={i} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} className={`relative flex-1 cursor-pointer rounded-sm ${i === shown ? "bg-hover" : ""}`}>
                                        <span className="absolute bottom-0 left-[16%] w-[32%] rounded-t-[3px] bg-plan" style={{ height: height(q.calculated) }} />
                                        <span className="absolute bottom-0 left-[52%] w-[32%] rounded-t-[3px] bg-this-year" style={{ height: height(paidOf(q)) }} />
                                    </span>
                                ))}
                            </span>
                        </span>
                        <span />
                        <span className="flex">
                            {months.map((_, i) => <span key={i} className={`flex-1 text-center ${i === shown ? "font-semibold text-foreground" : ""}`}><span className="@md:hidden">{letter(i)}</span><span className="hidden @md:inline">{name(i)}</span></span>)}
                        </span>
                        <span className="hidden text-right @md:block">{products ? "" : t.gap}</span>
                        <span className="hidden @md:flex">
                            {months.map((q, i) => (
                                <span key={i} className="flex-1 truncate text-center font-numeric">
                                    {products || q.variance === null ? "" : <span className={q.variance > 0 ? "text-bad" : q.variance < 0 ? "text-good" : ""}>{q.variance > 0 ? "+" : ""}{formatShortEuro(q.variance, culture)}</span>}
                                </span>
                            ))}
                        </span>
                    </div>
                    <p className={`flex flex-wrap gap-x-4 gap-y-1 ${NOTE}`}>
                        {legend("bg-plan", t.calculated)}
                        {!products && legend("bg-this-year", t.paid)}
                    </p>
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The distributors

/**
 * Each distributor with the calculated and the paid discount as two bars on one scale, and the difference with its
 * change, the largest either way first. Under a filter on the products only the calculated bar shows.
 */
function DistributorsList({ period, filters, products }: { period: Period; filters: Filters; products: boolean }) {
    const { culture, t, w } = useWords();
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.distributorsQuery(period, filters) });
    const rows = rowsOf<Distributor>(result.data);
    const max = Math.max(1, ...rows.flatMap((r) => [r.calculated ?? 0, products ? 0 : r.paid ?? 0]));
    const width = (v: number | null) => ({ width: `${(Math.max(0, v ?? 0) / max) * 100}%`, minWidth: (v ?? 0) > 0 ? 2 : undefined });
    return (
        waiting(result.data, "h-48") ??
        (rows.length === 0 ? (
            <p className="text-200 leading-200 text-muted-foreground">{t.noPromotions}</p>
        ) : (
            <ul className="grid content-start">
                {rows.map((r) => (
                    <li
                        key={r.distributor ?? ""}
                        className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-3 border-b border-border py-2 text-200 leading-200"
                        title={`${r.distributor ?? w.filterBlank}\n${t.calculated}: ${formatEuro(r.calculated, culture)}\n${t.paid}: ${formatEuro(r.paid, culture)}`}
                    >
                        <span className="grid min-w-0 gap-1">
                            <span className="truncate font-semibold text-foreground">{r.distributor ?? w.filterBlank}</span>
                            <span className="grid gap-0.5" aria-hidden="true">
                                <span className="block h-1.5 rounded-full bg-plan" style={width(r.calculated)} />
                                {!products && <span className="block h-1.5 rounded-full bg-this-year" style={width(r.paid)} />}
                            </span>
                        </span>
                        <span className="grid text-right">
                            <Gap value={products ? null : r.variance} />
                            <span className="text-100 leading-100">{!products && <Percent value={r.index} base={r.calculated} rise="bad" />}</span>
                        </span>
                    </li>
                ))}
            </ul>
        ))
    );
}

/** By distributor: the distributors' list in a card. A credit note pays the distributor, so this is where the two meet. */
function DistributorsCard({ period, filters, products }: { period: Period; filters: Filters; products: boolean }) {
    const { t } = useWords();
    return (
        <section className={CARD} aria-label={t.distributorsTitle}>
            <div>
                <h2 className={TITLE}>{t.distributorsTitle}</h2>
                <p className={NOTE}>{products ? t.promotionsItem : t.distributorsNote}</p>
            </div>
            <DistributorsList period={period} filters={filters} products={products} />
        </section>
    );
}
// ---------------------------------------------------------------------------------------------
// The retailers and the products

type SortKey = "sales" | "calculated" | "rate";

/** One width for every column of numbers: in a narrow card the name over the discount and the rate, every column beside the name in a wider one. */
const gridOf = (retailer: boolean) =>
    `grid grid-cols-2 items-center gap-x-4 gap-y-1 @min-[34rem]:gap-x-3 @min-[54rem]:gap-x-4 ${retailer ? "@min-[34rem]:grid-cols-[1.5rem_minmax(0,1fr)_repeat(4,5.25rem)] @min-[54rem]:grid-cols-[1.5rem_minmax(0,1fr)_repeat(4,7.5rem)]" : "@min-[34rem]:grid-cols-[1.5rem_minmax(0,1fr)_repeat(3,5.25rem)] @min-[54rem]:grid-cols-[1.5rem_minmax(0,1fr)_repeat(3,7.5rem)]"}`;

/**
 * Where the promotions go: a switch between the retailers and the products, one row for each with promoted sell-out, the
 * largest calculated discount first, its place in the order beside the name: the promoted sell-out, the discount, its
 * rate as a pill and, for a retailer, its share of the discount as a bar with the share beside it. A search by name with
 * the count of the rows; the head stays in place while the rows scroll and sorts. The paid discount goes to the
 * distributor, so it has no row here.
 */
function RowsCard({ period, filters }: { period: Period; filters: Filters }) {
    const { culture, t, w } = useWords();
    const [kind, setKind] = useState<RowKind>("retailer");
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "calculated", descending: true });
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.rowsQuery(kind, period, filters) });
    const rows = useMemo(() => rowsOf<Row>(result.data), [result.data]);
    const shown = useMemo(() => {
        const term = search.trim().toLowerCase();
        return rows
            .filter((r) => term === "" || (r.name ?? "").toLowerCase().includes(term))
            .sort((a, b) => {
                const [x, y] = [a[sort.key], b[sort.key]];
                if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
                return sort.descending ? y - x : x - y;
            });
    }, [rows, search, sort]);
    const retailer = kind === "retailer";
    const grid = gridOf(retailer);
    const topShare = Math.max(0.0001, ...rows.map((r) => r.share ?? 0));
    const euro = (v: number | null) => formatEuro(v, culture);
    const head = (key: SortKey, label: string, hint: string, wide?: boolean) => {
        const active = sort.key === key;
        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
        return (
            <button
                type="button"
                onClick={() => setSort({ key, descending: active ? !sort.descending : true })}
                title={hint}
                className={`${wide ? "hidden @min-[34rem]:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded text-right pointer-coarse:-my-2.5 pointer-coarse:min-h-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
            >
                {active && <Arrow className="size-3 shrink-0" aria-hidden="true" />}
                {label}
            </button>
        );
    };

    return (
        <section className={`${CARD} min-[1400px]:h-[36rem]`} aria-label={t.rowsTitle}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{t.rowsTitle}</h2>
                    <p className={NOTE}>{t.rowsNote}</p>
                </div>
                <Switch<RowKind>
                    label={t.rowsTitle}
                    value={kind}
                    onChange={(next) => {
                        setKind(next);
                        setSearch("");
                    }}
                    options={[{ id: "retailer", label: t.retailers }, { id: "item", label: t.products }]}
                />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={retailer ? t.searchRetailer : t.searchProduct}
                    aria-label={retailer ? t.searchRetailer : t.searchProduct}
                    className="pointer-coarse:min-h-11 w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-xs"
                />
                <span className={`font-numeric ${NOTE}`}>{formatWhole(shown.length, culture)} / {formatWhole(rows.length, culture)}</span>
            </div>
            {waiting(result.data, "h-64") ?? (
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border">
                        <div className={`${grid} border-b border-strong-border bg-muted/60 px-3 py-2.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                            <span className="hidden @min-[34rem]:block">#</span>
                            <span className="col-span-full @min-[34rem]:col-span-1">{retailer ? t.retailer : t.product}</span>
                            {head("sales", t.promotedSalesShort, t.tipPromotedSales, true)}
                            {head("calculated", t.calculated, t.tipCalculated)}
                            {head("rate", t.rate, t.tipRate)}
                            {retailer && <span className="hidden text-right @min-[34rem]:block" title={t.tipShareOfDiscount}>{t.ofDiscount}</span>}
                        </div>
                        <ul className="max-h-[30rem] min-h-0 overflow-y-auto overscroll-contain min-[1400px]:max-h-none min-[1400px]:flex-1">
                            {shown.map((r, i) => (
                                <li key={`${r.name}-${i}`} className={`${grid} border-b border-border px-3 py-2.5 text-right text-200 leading-200 transition-colors last:border-b-0 hover:bg-hover`}>
                                    <span className={`hidden size-6 place-items-center rounded-full font-numeric text-100 leading-100 @min-[34rem]:grid ${i < 3 ? "bg-plan text-card" : "bg-muted text-muted-foreground"}`}>{i + 1}</span>
                                    <span className="col-span-full truncate text-left font-semibold text-foreground @min-[34rem]:col-span-1" title={r.name ?? undefined}>{r.name ?? w.filterBlank}</span>
                                    <span className="hidden font-numeric whitespace-nowrap text-muted-foreground @min-[34rem]:block">{euro(r.sales)}</span>
                                    <span className="font-numeric font-bold whitespace-nowrap text-emphasis-foreground">{euro(r.calculated)}</span>
                                    <span className="flex justify-end">
                                        <span className="rounded-full bg-muted px-2 py-0.5 font-numeric text-100 leading-100 font-semibold whitespace-nowrap text-foreground">{formatShare(r.rate, culture)}</span>
                                    </span>
                                    {retailer && (
                                        <span className="hidden items-center gap-2 @min-[34rem]:flex">
                                            <span className="block h-1.5 flex-1 rounded-full bg-muted" aria-hidden="true">
                                                <span className="block h-full rounded-full bg-plan" style={{ width: `${(Math.max(0, r.share ?? 0) / topShare) * 100}%` }} />
                                            </span>
                                            <span className="w-11 font-numeric whitespace-nowrap text-foreground">{formatShare(r.share, culture)}</span>
                                        </span>
                                    )}
                                </li>
                            ))}
                            {shown.length === 0 && <li className="px-3 py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
                        </ul>
                    </div>
                    <p className={NOTE}>{t.paidNoRow}</p>
                </div>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The promotions of the period

/**
 * Promotions in the period: each product with a promotion that runs on a day of the period, its name once over its
 * promotions, each promotion a row with its days and its steps, from the quantity a retailer buys to the discount it then
 * earns, the discount in bold. A search by product, a count of the products and the promotions, and a box that scrolls
 * under the product's name.
 */
function StepsCard({ period, filters }: { period: Period; filters: Filters }) {
    const { culture, t, w } = useWords();
    const [search, setSearch] = useState("");
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.stepsQuery(period, filters) });
    const products = useMemo(() => {
        const byItem = new Map<string, Map<string, { days: string; steps: Step[] }>>();
        for (const s of rowsOf<Step>(result.data)) {
            const item = s.item ?? w.filterBlank;
            const days = `${formatDate(toModelDate(s.start_date), culture)} – ${formatDate(toModelDate(s.end_date), culture)}`;
            if (!byItem.has(item)) byItem.set(item, new Map());
            const periods = byItem.get(item) as Map<string, { days: string; steps: Step[] }>;
            if (!periods.has(days)) periods.set(days, { days, steps: [] });
            periods.get(days)?.steps.push(s);
        }
        return [...byItem.entries()].map(([item, periods]) => ({ item, periods: [...periods.values()] }));
    }, [result.data, culture, w.filterBlank]);
    const term = search.trim().toLowerCase();
    const shown = term === "" ? products : products.filter((p) => p.item.toLowerCase().includes(term));
    const promotions = products.reduce((n, p) => n + p.periods.length, 0);

    return (
        <section className={`${CARD} min-[1400px]:h-[36rem]`} aria-label={t.steps}>
            <div>
                <h2 className={TITLE}>{t.steps}</h2>
                <p className={NOTE}>{t.stepsNote}</p>
            </div>
            {waiting(result.data, "h-48") ??
                (products.length === 0 ? (
                    <p className="text-200 leading-200 text-muted-foreground">{t.noSteps}</p>
                ) : (
                    <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`font-numeric ${NOTE}`}>{t.stepsCount(formatWhole(products.length, culture), formatWhole(promotions, culture))}</span>
                            <input
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={t.searchProduct}
                                aria-label={t.searchProduct}
                                className="pointer-coarse:min-h-11 w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56"
                            />
                        </div>
                        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 border-b border-strong-border px-1 pb-1.5 text-100 leading-100 font-semibold text-muted-foreground">
                            <span>{t.colPeriod}</span>
                            <span>{t.colSteps}</span>
                        </div>
                        <ul className="-mt-4 max-h-[26rem] min-h-0 overflow-y-auto overscroll-contain min-[1400px]:max-h-none min-[1400px]:flex-1">
                            {shown.map((p) => (
                                <li key={p.item}>
                                    <p className="sticky top-0 z-[1] truncate border-b border-border bg-card px-1 pt-3 pb-1.5 text-200 leading-200 font-semibold text-foreground" title={p.item}>{p.item}</p>
                                    <ul>
                                        {p.periods.map((g) => (
                                            <li key={g.days} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 px-1 py-1.5 text-200 leading-200 odd:bg-muted/40">
                                                <span className="font-numeric whitespace-nowrap text-muted-foreground">{g.days}</span>
                                                <span className="flex flex-wrap gap-x-3 gap-y-1 font-numeric">
                                                    {g.steps.map((s, i) => (
                                                        <span key={i} className="whitespace-nowrap text-muted-foreground" title={`${t.step} ${formatWhole(s.quantity_step, culture)}: ${formatShare(s.discount, culture)}`}>
                                                            {formatWhole(s.quantity_step, culture)}+ → <span className="font-semibold text-emphasis-foreground">{formatShare(s.discount, culture)}</span>
                                                        </span>
                                                    ))}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </li>
                            ))}
                            {shown.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
                        </ul>
                    </>
                ))}
        </section>
    );
}
// ---------------------------------------------------------------------------------------------

/**
 * Investment → Promotions: whether the promotions are paid as they are given, and where they go
 * (`queries/investment/promotions.ts`). The period bar and the filters on the products apply; the partner filter does not.
 * From 1400px wide in three rows: the figures across the width, the months beside the distributors, and the retailers
 * or the products beside the promotions of the period; below 1400px one under the other.
 */
export function PromotionsPage() {
    const { period, filters, setPeriod } = useContoso();
    const products = filtersItems({ ...filters, partner: [] });
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.figuresQuery(period, filters) });
    const f = rowsOf<Figures>(result.data)[0];
    const row = "grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";
    const pending: ReactNode = waiting(result.data, "h-36");

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <PeriodBar period={period} onChange={setPeriod} />
            {f ? <FiguresCard f={f} products={products} period={period} /> : pending}
            <div className={row}>
                <MonthsCard filters={filters} products={products} />
                <DistributorsCard period={period} filters={filters} products={products} />
            </div>
            <div className={row}>
                <RowsCard period={period} filters={filters} />
                <StepsCard period={period} filters={filters} />
            </div>
        </div>
    );
}
