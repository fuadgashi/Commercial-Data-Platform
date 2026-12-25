import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, X } from "lucide-react";

import { Block, SidePanel } from "@/features/contoso/partners-page";
import { Dot } from "@/features/contoso/parts";
import { PeriodBar } from "@/features/contoso/period-picker";
import { Switch } from "@/features/contoso/retailers";
import { Calculation, Figure, OpenTitle, PanelTop, Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatDate, formatEuro, formatMonth, formatMonthLetter, formatPercent, formatShare, formatShortEuro, formatWhole, toModelDate } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, investmentOverview, investmentPromotions } from "@/queries";
import type { CreditKind, CreditLine, InvestmentKpis, InvestmentMonth, InvestmentPartner } from "@/queries/investment/overview";
import type { Figures as PromotionFigures } from "@/queries/investment/promotions";
import { filtersItems, type Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";
import { PromotionsPanelBody } from "./promotions-page";
import { CARD, NOTE, periodText, TITLE, useWords, waiting } from "./shared";

// ---------------------------------------------------------------------------------------------
// The investment

/**
 * Investment in sales: the investment in total, its two parts, on the invoices and by credit note, and its share of the
 * sales at list price, each with the same days last year and the change, a rise in red as the investment is a cost. A tap
 * opens the side panel with how it is counted and the calculation line by line. A credit note carries no product, so
 * under a filter on the products (`products`) the card reads the discount on the invoices alone.
 */
function FiguresCard({ k, products, period }: { k: InvestmentKpis; products: boolean; period: Period }) {
    const { culture, t, w } = useWords();
    const [open, setOpen] = useState(false);
    const lastYear = new Date().getFullYear() - 1;
    const euro = (v: number | null) => formatEuro(v, culture);
    const share = (v: number | null) => formatShare(v, culture);
    const cost = (value: number | null, base: number | null) => <Percent value={value} base={base} rise="bad" />;
    const total = products ? { value: k.invoice, prior: k.invoice_prior, index: k.invoice_index } : { value: k.total, prior: k.total_prior, index: k.total_index };
    const part = products ? { value: k.invoice_share, prior: k.invoice_share_prior, index: k.invoice_share_index } : { value: k.share, prior: k.share_prior, index: k.share_index };
    const onOpen = () => setOpen(true);

    return (
        <section className={`relative ${CARD}`} aria-label={t.figuresTitle}>
            <OpenTitle title={t.figuresTitle} onOpen={onOpen} />
            <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Figure label={t.total} value={euro(total.value)} note={`${lastYear}: ${euro(total.prior)}`} tip={products ? t.howItem : t.tipTotal} onOpen={onOpen}>{cost(total.index, total.prior)}</Figure>
                <Figure label={t.invoice} value={euro(k.invoice)} note={`${lastYear}: ${euro(k.invoice_prior)}`} tip={t.tipInvoice} end onOpen={onOpen}>{cost(k.invoice_index, k.invoice_prior)}</Figure>
                <Figure label={t.credit} value={products ? "–" : euro(k.credit)} note={products ? t.howItem : `${lastYear}: ${euro(k.credit_prior)}`} tip={t.tipCredit} onOpen={onOpen}>{products ? null : cost(k.credit_index, k.credit_prior)}</Figure>
                <Figure label={t.share} value={share(part.value)} note={`${lastYear}: ${share(part.prior)}`} tip={t.tipShare} end onOpen={onOpen}>{cost(part.index, part.prior)}</Figure>
            </div>
            <SidePanel open={open} title={t.figuresTitle} subtitle={periodText(period, culture)} onClose={() => setOpen(false)}>
                <PanelTop value={euro(total.value)} change={cost(total.index, total.prior)} how={products ? t.howItem : t.howTotal} />
                <Calculation
                    lines={[
                        { label: t.listLine, value: euro(k.list), prior: euro(k.list_prior), change: <Percent value={k.list_index} base={k.list_prior} /> },
                        { label: t.invoice, sign: products ? undefined : "+", value: euro(k.invoice), prior: euro(k.invoice_prior), change: cost(k.invoice_index, k.invoice_prior) },
                        ...(products
                            ? []
                            : [
                                { label: t.credit, sign: "+" as const, value: euro(k.credit), prior: euro(k.credit_prior), change: cost(k.credit_index, k.credit_prior) },
                                { label: t.total, sign: "=" as const, value: euro(k.total), prior: euro(k.total_prior), change: cost(k.total_index, k.total_prior) },
                            ]),
                        { label: t.share, value: share(part.value), prior: share(part.prior), change: cost(part.index, part.prior) },
                    ]}
                />
                <p className={NOTE}>{w.sameDaysHint}</p>
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The months

type Month = Omit<InvestmentMonth, "year_month_key">;

const NO_MONTH: Month = { invoice: null, credit: null, total: null, total_prior: null, total_index: null, share: null, share_prior: null, share_index: null };

/**
 * Investment by month: the 12 months of this year, the investment as a column of its two parts, the invoices dark and
 * the credit notes light, inside the wider bar of the same month last year, and the share of the sales as a line on the
 * scale on the right. Two tiles over the chart show one month: this month, or the month under the pointer, the tap or,
 * once the chart has the focus, the arrow keys. Under a filter on the products the columns hold the invoices alone.
 */
function MonthsCard({ filters, products }: { filters: Filters; products: boolean }) {
    const { culture, t } = useWords();
    const [at, setAt] = useState<number | null>(null);
    const result = useSemanticModelQuery({ connection, query: investmentOverview.monthsQuery(filters) });
    const today = new Date();
    const year = today.getFullYear();
    const byKey = new Map(rowsOf<InvestmentMonth>(result.data).map((m) => [m.year_month_key, m]));
    const months: Month[] = Array.from({ length: 12 }, (_, i) => byKey.get(year * 100 + i + 1) ?? NO_MONTH);
    const shown = at ?? today.getMonth();
    const m = months[shown];
    const name = (i: number) => formatMonth(new Date(year, i, 1), culture);
    const letter = (i: number) => formatMonthLetter(new Date(year, i, 1), culture);
    const credit = (q: Month) => (products ? 0 : Math.max(0, q.credit ?? 0));
    const totalOf = (q: Month) => (products ? q.invoice : q.total);

    const top = Math.max(1, ...months.flatMap((q) => [Math.max(0, q.invoice ?? 0) + credit(q), q.total_prior ?? 0]));
    const height = (v: number) => `${(Math.max(0, v) / top) * 100}%`;
    const shareTop = Math.max(0.01, ...months.flatMap((q) => [q.share ?? 0]));
    const x = (i: number) => ((i + 0.5) / 12) * 100;
    const y = (share: number) => 100 - Math.min(1, Math.max(0, share / shareTop)) * 100;
    const path = months.map((q, i) => (q.share === null ? "" : `${i > 0 && months[i - 1].share !== null ? "L" : "M"}${x(i)} ${y(q.share)}`)).join(" ");

    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt(Math.min(11, Math.max(0, shown + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const tile = (label: string, value: string, prior: string, change: ReactNode) => (
        <div className="grid min-w-0 content-start gap-0.5 rounded-xl bg-muted/60 px-3 py-2">
            <p className="text-100 leading-100 font-semibold text-muted-foreground">{label} · {name(shown)} {year}</p>
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-100 leading-100">
                <span className="font-numeric text-400 leading-400 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground">{value}</span>
                {change}
            </p>
            <p className={`flex items-center gap-1.5 font-numeric whitespace-nowrap ${NOTE}`}><Dot series="last" />{year - 1}: {prior}</p>
        </div>
    );
    const legend = (mark: ReactNode, label: string) => <span className="inline-flex items-center gap-1.5">{mark}{label}</span>;

    return (
        <section className={`@container ${CARD}`} aria-label={t.monthsTitle}>
            <div>
                <h2 className={TITLE}>{t.monthsTitle}</h2>
                <p className={NOTE}>{t.monthsNote}</p>
            </div>
            {waiting(result.data, "h-64") ?? (
                <>
                    <div className="grid grid-cols-2 gap-2.5" aria-live="polite">
                        {tile(products ? t.invoice : t.total, formatEuro(totalOf(m), culture), formatEuro(m.total_prior, culture), <Percent value={m.total === null ? null : m.total_index} base={m.total_prior} rise="bad" />)}
                        {tile(t.share, formatShare(m.share, culture), formatShare(m.share_prior, culture), <Percent value={m.share === null ? null : m.share_index} base={m.share_prior} rise="bad" />)}
                    </div>
                    <div
                        tabIndex={0}
                        role="img"
                        aria-label={months.map((q, i) => `${name(i)}: ${formatEuro(totalOf(q), culture)}, ${formatShare(q.share, culture)}; ${year - 1}: ${formatEuro(q.total_prior, culture)}`).join(". ")}
                        onKeyDown={onKey}
                        onBlur={() => setAt(null)}
                        onMouseLeave={() => setAt(null)}
                        className="grid flex-1 grid-cols-[3.75rem_minmax(0,1fr)_2.5rem] grid-rows-[minmax(11rem,1fr)_auto] gap-2 rounded-md text-[0.6875rem] leading-none text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <span className="flex flex-col justify-between text-right font-numeric">
                            <span>{formatShortEuro(top, culture)}</span>
                            <span>{formatShortEuro(0, culture)}</span>
                        </span>
                        <span className="relative block border-b border-strong-border">
                            <span className="absolute inset-0 flex">
                                {months.map((q, i) => (
                                    <span key={i} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} className={`relative flex-1 cursor-pointer rounded-sm ${i === shown ? "bg-hover" : ""}`}>
                                        {q.total_prior !== null && <span className="absolute inset-x-[12%] bottom-0 rounded-t-[3px] bg-last-year/70" style={{ height: height(q.total_prior) }} />}
                                        <span className="absolute inset-x-[30%] bottom-0 flex flex-col-reverse overflow-hidden rounded-t-[3px]" style={{ height: height(Math.max(0, q.invoice ?? 0) + credit(q)) }}>
                                            <span className="bg-this-year" style={{ flexGrow: Math.max(0, q.invoice ?? 0) }} />
                                            {credit(q) > 0 && <span className="bg-this-year/45" style={{ flexGrow: credit(q) }} />}
                                        </span>
                                    </span>
                                ))}
                            </span>
                            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
                                <path d={path} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={2} strokeLinejoin="round" className="stroke-signal" />
                            </svg>
                            {months.map((q, i) => q.share !== null && (
                                <span key={i} className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal ring-2 ring-card" style={{ left: `${x(i)}%`, top: `${y(q.share)}%` }} />
                            ))}
                        </span>
                        <span className="flex flex-col justify-between font-numeric">
                            <span>{formatPercent(shareTop, culture)}</span>
                            <span>{formatPercent(0, culture)}</span>
                        </span>
                        <span />
                        <span className="flex">
                            {months.map((_, i) => <span key={i} className={`flex-1 text-center ${i === shown ? "font-semibold text-foreground" : ""}`}><span className="@md:hidden">{letter(i)}</span><span className="hidden @md:inline">{name(i)}</span></span>)}
                        </span>
                        <span />
                    </div>
                    <p className={`flex flex-wrap gap-x-4 gap-y-1 ${NOTE}`}>
                        {legend(<span className="size-2.5 rounded-[2px] bg-this-year" aria-hidden="true" />, t.legendInvoice)}
                        {!products && legend(<span className="size-2.5 rounded-[2px] bg-this-year/45" aria-hidden="true" />, t.legendCredit)}
                        {legend(<span className="size-2.5 rounded-[2px] bg-last-year/70" aria-hidden="true" />, t.legendLast)}
                        {legend(<span className="h-0.5 w-3.5 rounded-full bg-signal" aria-hidden="true" />, t.legendShare)}
                    </p>
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The credit notes

/**
 * The credit-note lines of one kind, or of every kind, in a side panel: the amount of the kind and the count of its lines,
 * a search, then a table in a box that scrolls under its head: the day and the document, the partner with the words of the
 * line under it, and the amount; the largest first, at most `LINES_LIMIT`. The query runs only once the panel has opened.
 */
function LinesList({ period, filters, kind, amount }: { period: Period; filters: Filters; kind: string | null; amount: number | null }) {
    const { culture, t, w } = useWords();
    const [search, setSearch] = useState("");
    const result = useSemanticModelQuery({ connection, query: investmentOverview.linesQuery(period, filters, kind) });
    const all = rowsOf<CreditLine>(result.data);
    const more = all.length > investmentOverview.LINES_LIMIT;
    const capped = more ? all.slice(0, investmentOverview.LINES_LIMIT) : all;
    const term = search.trim().toLowerCase();
    const lines = capped.filter((l) => term === "" || [l.name, l.document_no, l.description].some((v) => v?.toLowerCase().includes(term)));
    const GRID = "grid grid-cols-[5.5rem_minmax(0,1fr)_6rem] gap-x-3";
    return (
        <>
            {amount !== null && <p className="font-numeric text-500 leading-500 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground">{formatEuro(amount, culture)}</p>}
            <Block title={more ? t.more(formatWhole(investmentOverview.LINES_LIMIT, culture)) : t.linesTitle}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`font-numeric ${NOTE}`}>{t.linesCount(formatWhole(capped.length, culture))}</span>
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={t.search}
                        aria-label={t.search}
                        className="pointer-coarse:min-h-11 w-full rounded-md border border-strong-border bg-card px-2.5 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </div>
                {waiting(result.data, "h-48") ?? (
                    <div className="overflow-hidden rounded-xl border border-border">
                        <div className={`${GRID} border-b border-strong-border bg-muted/60 px-3 py-2 text-100 leading-100 font-semibold text-muted-foreground`}>
                            <span>{t.colDate}</span>
                            <span>{t.partner}</span>
                            <span className="text-right">{t.colAmount}</span>
                        </div>
                        <ul className="max-h-[26rem] overflow-y-auto overscroll-contain">
                            {lines.map((l, i) => (
                                <li key={`${l.document_no}-${i}`} className={`${GRID} border-b border-border px-3 py-2 text-200 leading-200 last:border-b-0 even:bg-muted/30`} title={[l.name, l.document_no, l.credit_kind, l.description].filter(Boolean).join("\n")}>
                                    <span className="grid content-start">
                                        <span className="font-numeric whitespace-nowrap text-foreground">{formatDate(toModelDate(l.date), culture)}</span>
                                        <span className={`truncate font-numeric ${NOTE}`}>{l.document_no}</span>
                                    </span>
                                    <span className="grid min-w-0 content-start">
                                        <span className="truncate font-semibold text-foreground">{l.name ?? w.filterBlank}</span>
                                        <span className={`truncate ${NOTE}`}>{kind === null && l.credit_kind ? `${l.credit_kind} · ` : ""}{l.description}</span>
                                    </span>
                                    <span className="text-right font-numeric font-semibold whitespace-nowrap text-emphasis-foreground">{formatEuro(l.amount, culture)}</span>
                                </li>
                            ))}
                            {lines.length === 0 && <li className={`px-3 py-2 ${NOTE}`}>{t.noLines}</li>}
                        </ul>
                    </div>
                )}
            </Block>
        </>
    );
}

/**
 * Credit notes by kind: each kind of the period with its amount, its share of the credit notes on a bar and the
 * change against the same days last year, the largest first. A tap on a kind, or on "every credit note", opens its lines
 * in a side panel. A credit note carries no product, so the kinds read every product and say so under a filter on them.
 */
function KindsCard({ period, filters, products }: { period: Period; filters: Filters; products: boolean }) {
    const { culture, t } = useWords();
    const [open, setOpen] = useState<{ kind: string | null; amount: number | null } | null>(null);
    const [held, setHeld] = useState<{ kind: string | null; amount: number | null } | null>(null);
    const result = useSemanticModelQuery({ connection, query: investmentOverview.kindsQuery(period, filters) });
    const kinds = rowsOf<CreditKind>(result.data);
    const sum = kinds.reduce((s, k) => s + Math.max(0, k.amount ?? 0), 0);
    const show = (kind: string | null, amount: number | null) => {
        setHeld({ kind, amount });
        setOpen({ kind, amount });
    };

    return (
        <section className={CARD} aria-label={t.kindsTitle}>
            <div>
                <h2 className={TITLE}>{t.kindsTitle}</h2>
                <p className={NOTE}>{products ? t.kindsItem : t.kindsNote}</p>
            </div>
            {waiting(result.data, "h-48") ??
                (kinds.length === 0 ? (
                    <p className="text-200 leading-200 text-muted-foreground">{t.noKinds}</p>
                ) : (
                    <>
                        <ul className="-mx-2 grid flex-1 content-start gap-0.5">
                            {kinds.map((k) => {
                                const share = sum > 0 ? Math.max(0, k.amount ?? 0) / sum : 0;
                                return (
                                    <li key={k.credit_kind ?? ""}>
                                        <button
                                            type="button"
                                            aria-haspopup="dialog"
                                            onClick={() => show(k.credit_kind, k.amount)}
                                            className="pointer-coarse:min-h-11 grid w-full grid-cols-[minmax(0,1fr)_6rem_4.5rem] items-center gap-x-3 rounded-lg px-2 py-2 text-left text-200 leading-200 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <span className="grid min-w-0 gap-1">
                                                <span className="truncate font-semibold text-foreground">{k.credit_kind}</span>
                                                <span className="block h-1.5 rounded-full bg-muted" aria-hidden="true">
                                                    <span className="block h-full rounded-full bg-this-year" style={{ width: `${share * 100}%`, minWidth: share > 0 ? 2 : undefined }} />
                                                </span>
                                            </span>
                                            <span className="grid text-right font-numeric whitespace-nowrap">
                                                <span className="font-semibold text-emphasis-foreground">{formatEuro(k.amount, culture)}</span>
                                                <span className={NOTE}>{formatShare(share, culture)} {t.ofCredit}</span>
                                            </span>
                                            <span className="text-right text-100 leading-100"><Percent value={k.amount === null ? null : k.amount_index} base={k.amount_prior} rise="bad" /></span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => show(null, null)}
                            className="inline-flex items-center gap-1 self-start rounded-full px-2.5 py-1 pointer-coarse:min-h-11 text-200 leading-200 font-semibold text-brand-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {t.allLines}
                            <ChevronRight className="size-3.5" aria-hidden="true" />
                        </button>
                    </>
                ))}
            <SidePanel open={open !== null} title={held?.kind ?? t.linesTitle} subtitle={periodText(period, culture)} onClose={() => setOpen(null)}>
                {held && <LinesList key={held.kind ?? ""} period={period} filters={filters} kind={held.kind} amount={held.amount} />}
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The promotions

/**
 * Promotions: the discount the promotions give against the discount the credit notes pay for them, as two bars on one
 * scale, and one sentence that says which way, with the difference in red when more was paid. A tap opens the side panel
 * of the promotions: the calculation against last year and each distributor. The promotions read the filters on the
 * items only; with a product filtered only the calculated discount shows, as a credit note carries no product.
 */
function PromotionsCard({ period, filters, products }: { period: Period; filters: Filters; products: boolean }) {
    const { culture, t } = useWords();
    const [open, setOpen] = useState(false);
    const result = useSemanticModelQuery({ connection, query: investmentPromotions.figuresQuery(period, filters) });
    const p = rowsOf<PromotionFigures>(result.data)[0];
    const euro = (v: number | null) => formatEuro(v, culture);
    const scale = Math.max(1, p?.calculated ?? 0, products ? 0 : p?.paid ?? 0);
    const bar = (label: string, value: number | null, tone: string) => (
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-x-3 text-200 leading-200">
            <span className="text-muted-foreground">{label}</span>
            <span className="block h-2.5 rounded-full bg-muted" aria-hidden="true">
                <span className={`block h-full rounded-full ${tone}`} style={{ width: `${(Math.max(0, value ?? 0) / scale) * 100}%` }} />
            </span>
            <span className="text-right font-numeric font-semibold whitespace-nowrap text-emphasis-foreground">{euro(value)}</span>
        </div>
    );
    const gap = products ? null : p?.variance ?? null;
    const said = gap === null ? null : gap > 0 ? t.paidMore : gap < 0 ? t.paidLess : t.paidSame;

    return (
        <section className={`relative ${CARD}`} aria-label={t.promotionsTitle}>
            <OpenTitle title={t.promotionsTitle} onOpen={() => setOpen(true)} />
            {waiting(result.data, "h-36") ??
                (!p || (p.calculated === null && p.paid === null) ? (
                    <p className="text-200 leading-200 text-muted-foreground">{t.noPromotions}</p>
                ) : (
                    <div className="grid content-start gap-3">
                        <div className="grid gap-2" title={`${t.calculated}: ${t.tipCalculated}\n${t.paid}: ${t.tipPaid}`}>
                            {bar(t.calculated, p.calculated, "bg-plan")}
                            {!products && bar(t.paid, p.paid, "bg-this-year")}
                        </div>
                        {said && (
                            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-muted/60 px-3 py-2 text-200 leading-200" title={t.tipGap}>
                                <span className="text-foreground">{said}</span>
                                <span className="flex items-baseline gap-1.5">
                                    <span className={`font-numeric text-400 leading-400 font-bold whitespace-nowrap ${gap === 0 ? "text-muted-foreground" : (gap ?? 0) > 0 ? "text-bad" : "text-good"}`}>
                                        {(gap ?? 0) > 0 ? "+" : ""}{euro(gap)}
                                    </span>
                                    <span className="text-100 leading-100"><Percent value={p.index} base={p.calculated} rise="bad" /></span>
                                </span>
                            </p>
                        )}
                        {products && <p className={NOTE}>{t.promotionsItem}</p>}
                    </div>
                ))}
            <SidePanel open={open} title={t.promotionsTitle} subtitle={periodText(period, culture)} onClose={() => setOpen(false)}>
                {p && <PromotionsPanelBody f={p} products={products} />}
                <a href="#investment/promotions" className="pointer-coarse:min-h-11 inline-flex items-center gap-1 self-start rounded-full px-2.5 py-1 text-200 leading-200 font-semibold text-brand-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
                    {t.openPromotionsLink}
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                </a>
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The partners

type SortKey = "list" | "total" | "share";
type Rows = "all" | "rising";

function sortRows(rows: InvestmentPartner[], key: SortKey, descending: boolean): InvestmentPartner[] {
    return [...rows].sort((a, b) => {
        const [x, y] = [a[key], b[key]];
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
        return descending ? y - x : x - y;
    });
}

const rising = (r: InvestmentPartner) => r.share !== null && (r.share_prior ?? 0) > 0 && (r.share_index ?? 0) > 0;

/** One width for every column of numbers: in a narrow card the name over the investment and the share, all four columns beside the name in a wider one. */
const TABLE_GRID = "grid grid-cols-2 items-center gap-x-4 gap-y-1 @min-[34rem]:grid-cols-[1.5rem_minmax(0,1fr)_repeat(4,5.25rem)] @min-[34rem]:gap-x-3 @min-[54rem]:grid-cols-[1.5rem_minmax(10rem,1fr)_repeat(4,8.5rem)] @min-[54rem]:gap-x-4";

/**
 * Who receives the investment: one row per partner, the largest investment first, its place in the order beside the name: the
 * sales at list price; the investment of the period with the same days last year and the change under it; the mix of the
 * investment, the invoices dark and the credit notes light on one bar with the part by credit note under it; the share of
 * the sales with its change under it. The head stays in place while the rows scroll and sorts. A switch keeps the partners
 * whose share rose. A tap on a row chooses the partner for the whole page, a second tap lets it go.
 */
function PartnersTable({ period, filters, chosen, onChoose }: { period: Period; filters: Filters; chosen: string | null; onChoose: (name: string | null) => void }) {
    const { culture, t, w } = useWords();
    const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "total", descending: true });
    const [show, setShow] = useState<Rows>("all");
    const result = useSemanticModelQuery({ connection, query: investmentOverview.partnersQuery(period, filters) });
    const rows = useMemo(() => rowsOf<InvestmentPartner>(result.data), [result.data]);
    const shown = useMemo(() => sortRows(show === "all" ? rows : rows.filter(rising), sort.key, sort.descending), [rows, show, sort]);
    const wait = waiting(result.data, "h-80");
    if (wait) return wait;

    const year = new Date().getFullYear();
    const euro = (v: number | null) => formatEuro(v !== null && Math.abs(v) < 0.5 ? 0 : v, culture);
    const head = (key: SortKey, label: ReactNode, hint: string, wide?: boolean) => {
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
    const mix = (r: InvestmentPartner) => {
        const invoice = Math.max(0, r.invoice ?? 0);
        const credit = Math.max(0, r.credit ?? 0);
        const sum = invoice + credit;
        if (sum <= 0) return <span className="text-muted-foreground">–</span>;
        return (
            <span className="grid gap-1">
                <span className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className="bg-this-year" style={{ width: `${(invoice / sum) * 100}%` }} />
                    <span className="bg-this-year/40" style={{ width: `${(credit / sum) * 100}%` }} />
                </span>
                <span className="text-[10px] leading-3 text-muted-foreground">{t.creditPart(formatShare(credit / sum, culture))}</span>
            </span>
        );
    };

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Switch<Rows>
                    label={w.filters}
                    value={show}
                    onChange={setShow}
                    options={[
                        { id: "all", label: t.rows.all, count: formatWhole(rows.length, culture) },
                        { id: "rising", label: t.rows.rising, count: formatWhole(rows.filter(rising).length, culture) },
                    ]}
                />
                <p className={`flex flex-wrap gap-x-4 gap-y-1 ${NOTE}`}>
                    <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-this-year" aria-hidden="true" />{t.legendInvoice}</span>
                    <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-this-year/40" aria-hidden="true" />{t.legendCredit}</span>
                </p>
            </div>
            <div className="@container overflow-hidden rounded-xl border border-border">
                <div className={`${TABLE_GRID} border-b border-strong-border bg-muted/60 px-3 py-2.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                    <span className="hidden @min-[34rem]:block">#</span>
                    <span className="col-span-full @min-[34rem]:col-span-1">{t.partner}</span>
                    {head("list", t.salesShort, t.tipSales, true)}
                    {head("total", <><Dot series="this" />{t.totalShort} {year}</>, t.tipTotalColumn)}
                    <span className="hidden text-right @min-[34rem]:block" title={t.tipMix}>{t.mix}</span>
                    {head("share", t.shareShort, t.tipShareColumn)}
                </div>
                <ul className="max-h-[32rem] overflow-y-auto overscroll-contain">
                    {shown.map((r, i) => {
                        const name = r.name ?? w.filterBlank;
                        const isChosen = chosen !== null && chosen === r.name;
                        return (
                            <li key={name} className="border-b border-border last:border-b-0">
                                <button
                                    type="button"
                                    aria-pressed={isChosen}
                                    disabled={r.name === null}
                                    onClick={() => onChoose(isChosen ? null : r.name)}
                                    title={`${name}\n${t.invoice}: ${euro(r.invoice)} · ${t.credit}: ${euro(r.credit)}`}
                                    className={`pointer-coarse:min-h-11 ${TABLE_GRID} w-full px-3 py-3 text-right text-200 leading-200 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isChosen ? "bg-signal/10 shadow-[inset_3px_0_0_var(--color-signal)]" : "hover:bg-hover"}`}
                                >
                                    <span className={`hidden size-6 place-items-center rounded-full font-numeric text-100 leading-100 @min-[34rem]:grid ${i < 3 ? "bg-this-year text-card" : "bg-muted text-muted-foreground"}`}>{i + 1}</span>
                                    <span className={`col-span-full truncate text-left @min-[34rem]:col-span-1 ${isChosen ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"}`}>{name}</span>
                                    <span className="hidden font-numeric whitespace-nowrap text-muted-foreground @min-[34rem]:block">{euro(r.list)}</span>
                                    <span className="grid font-numeric whitespace-nowrap">
                                        <span className="font-semibold text-emphasis-foreground">{euro(r.total)}</span>
                                        <span className="text-[10px] leading-3 text-muted-foreground">{year - 1}: {euro(r.total_prior)}</span>
                                        <span className="text-[10px] leading-3"><Percent value={r.total === null ? null : r.total_index} base={r.total_prior} rise="bad" /></span>
                                    </span>
                                    <span className="hidden @min-[34rem]:block">{mix(r)}</span>
                                    <span className="grid font-numeric whitespace-nowrap">
                                        <span className="font-semibold text-foreground">{formatShare(r.share, culture)}</span>
                                        <span className="text-[10px] leading-3 text-muted-foreground">{year - 1}: {formatShare(r.share_prior, culture)}</span>
                                        <span className="text-[10px] leading-3"><Percent value={r.share === null ? null : r.share_index} base={r.share_prior} rise="bad" /></span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                    {shown.length === 0 && <li className="px-3 py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
                </ul>
            </div>
        </>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Investment → Overview: what Contoso spends to sell and who receives it (`queries/investment/overview.ts`). The period
 * bar and the filters of Contoso apply. From 1400px wide in three rows, the cards of a row as tall as each other: the
 * investment beside the promotions, the months beside the kinds of credit note, and the partners across the width; below
 * 1400px one under the other. A tap on a
 * partner chooses it: every other part reads it alone, the promotions excepted, and the table keeps every row; a new
 * period or new filters clear the choice.
 */
export function InvestmentPage() {
    const { t, w } = useWords();
    const { period, filters, setPeriod } = useContoso();
    const [held, setHeld] = useState<{ name: string | null; filters: Filters; period: Period }>({ name: null, filters, period });
    const chosen = held.filters === filters && held.period === period ? held.name : null;
    const choose = (name: string | null) => setHeld({ name, filters, period });
    const scoped = useMemo<Filters>(() => (chosen === null ? filters : { ...filters, partner: [chosen] }), [filters, chosen]);
    const products = filtersItems(scoped);

    const kpis = useSemanticModelQuery({ connection, query: investmentOverview.kpisQuery(period, scoped) });
    const k = rowsOf<InvestmentKpis>(kpis.data)[0];

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <div className={`flex flex-wrap items-center gap-3 ${chosen === null ? "max-lg:hidden" : ""}`}>
                <PeriodBar period={period} onChange={setPeriod} />
                {chosen !== null && (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-signal/10 py-1 pr-1 pl-3 text-200 leading-200 font-semibold text-signal">
                        <span className="truncate">{t.partner}: {chosen}</span>
                        <button type="button" onClick={() => choose(null)} aria-label={w.clearFilters} title={w.clearFilters} className="pointer-coarse:size-11 grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-signal/15 focus-visible:ring-2 focus-visible:ring-ring">
                            <X className="size-3.5" aria-hidden="true" />
                        </button>
                    </span>
                )}
            </div>

            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                {k ? <FiguresCard k={k} products={products} period={period} /> : waiting(kpis.data, "h-36")}
                <PromotionsCard period={period} filters={filters} products={products} />
            </div>
            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <MonthsCard filters={scoped} products={products} />
                <KindsCard period={period} filters={scoped} products={products} />
            </div>
            <section className={CARD} aria-label={t.partnersTitle}>
                <div>
                    <h2 className={TITLE}>{t.partnersTitle}</h2>
                    <p className={NOTE}>{t.partnersNote}</p>
                </div>
                <PartnersTable period={period} filters={filters} chosen={chosen} onChoose={choose} />
            </section>
        </div>
    );
}
