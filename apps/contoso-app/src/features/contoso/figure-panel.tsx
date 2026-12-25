import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronRight, Search, X } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { FIGURE_DESCRIPTION, formatDate, formatEuro, formatShare, formatWhole, toModelDate, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, contosoFigureDetail } from "@/queries";
import type { Figure, FigureDetail, InvoiceIssued, InvoiceItem, ItemReturned, ItemSold } from "@/queries/contoso/figure-detail";
import type { Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";
import { returned } from "@/queries/contoso/sales-kpis";

/** What the row of a figure already shows, on Sales or on Items, so the panel repeats it without a query. */
export interface FigureRow {
    key: Figure;
    icon: ComponentType<{ className?: string }>;
    title: string;
    value: string;
    full?: string;
    note?: string;
}

/** A line of the panel: a name and a value, with the sign that joins it to the lines above. */
interface Line {
    label: string;
    value: string;
    full?: string;
    sign?: "+" | "−" | "=" | "÷";
    strong?: boolean;
    tone?: "good" | "bad";
}

/** How long the panel takes to slide out, so its content stays until it is out of sight. */
const EXIT_MS = 320;
const EASE = [0.32, 0.72, 0, 1] as const;

/** The day of a date the model returns, at midnight in the viewer's time zone. */
function dayOf(value: unknown): Date | null {
    const moment = toModelDate(value);
    if (!moment || Number.isNaN(moment.getTime())) return null;
    return new Date(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate());
}

const n = (v: number | null | undefined) => v ?? null;

/** The lines of the calculation and of the figure's context, each value a measure of the model. */
function linesOf(figure: Figure, d: FigureDetail, culture: string, sameDays: string): { parts: Line[]; context: Line[] } {
    const w = words(culture);
    const euro = (v: number | null | undefined) => formatEuro(n(v), culture, true);
    const full = (v: number | null | undefined) => formatEuro(n(v), culture);

    switch (figure) {
        case "gross_profit":
            return {
                parts: [
                    { label: w.partNetSales, value: euro(d.net_sales), full: full(d.net_sales) },
                    { label: w.partCost, value: euro(d.cost), full: full(d.cost), sign: "−" },
                    { label: w.kpiGrossProfit, value: euro(d.gross_profit), full: full(d.gross_profit), sign: "=", strong: true },
                ],
                context: [
                    { label: w.partMargin, value: formatShare(n(d.margin), culture), strong: true },
                    { label: `${w.partMargin} · ${sameDays}`, value: formatShare(n(d.margin_prior), culture) },
                ],
            };
        case "products":
            return { parts: [], context: [] };
        case "payments":
            return {
                parts: [
                    { label: w.kpiPayments, value: euro(d.payments), full: full(d.payments), strong: true },
                    { label: w.partBalanceStart, value: euro(d.balance_start), full: full(d.balance_start) },
                    { label: w.partInvoiced, value: euro(d.invoiced), full: full(d.invoiced) },
                ],
                context: [],
            };
        case "invoices":
            return { parts: [], context: [] };
        case "returns":
            return { parts: [], context: [] };
        case "per_invoice":
            return { parts: [], context: [] };
    }
}


/** A section of the panel that fades and rises in, one after the other by `order`. */
function Section({ title, order, children }: { title?: string; order: number; children: ReactNode }) {
    const reduce = useReducedMotion();
    return (
        <motion.section
            className="flex flex-col gap-2"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.08 + order * 0.05, ease: EASE }}
        >
            {title && <h3 className="text-100 leading-100 font-semibold uppercase tracking-[0.06em] text-muted-foreground">{title}</h3>}
            {children}
        </motion.section>
    );
}

/** The text of How it is calculated: how a figure is calculated, in plain words. */
export function HowText({ text }: { text: string }) {
    return <p className="rounded-xl border-l-[3px] border-brand bg-muted/60 px-3.5 py-2.5 text-200 leading-200 text-foreground">{text}</p>;
}

/** A bar that grows from its start to `share` of the track. */
function GrowBar({ share, className, delay = 0, from = "left" }: { share: number; className: string; delay?: number; from?: "left" | "right" }) {
    const reduce = useReducedMotion();
    return (
        <motion.span
            className={`absolute inset-y-0 rounded-full ${from === "left" ? "left-0" : "right-0"} ${className}`}
            style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%`, originX: from === "left" ? 0 : 1 }}
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.6, delay: 0.15 + delay, ease: EASE }}
        />
    );
}

/** The lines of a section, on a tinted card. */
export function Lines({ lines }: { lines: Line[] }) {
    return (
        <ul className="rounded-xl bg-muted/60 px-3.5 py-2">
            {lines.map((l) => (
                <li key={l.label} className={`flex items-baseline justify-between gap-3 py-1 text-200 leading-200 ${l.sign === "=" ? "mt-0.5 border-t border-strong-border pt-1.5" : ""}`}>
                    <span className={`min-w-0 ${l.strong ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                        {l.sign && <span className="mr-1.5 inline-block w-3 text-center font-semibold text-foreground" aria-hidden="true">{l.sign}</span>}
                        {l.label}
                    </span>
                    <span
                        className={`whitespace-nowrap font-numeric ${l.strong ? "font-semibold" : ""} ${l.tone === "good" ? "text-good" : l.tone === "bad" ? "text-bad" : l.strong ? "text-emphasis-foreground" : "text-foreground"}`}
                        title={l.full}
                    >
                        {l.value}
                    </span>
                </li>
            ))}
        </ul>
    );
}

/** Net sales as one bar split into the cost and the gross profit, with the margin as the profit's share. */
function ProfitSplit({ netSales, cost, profit, margin }: { netSales: number | null; cost: number | null; profit: number | null; margin: number | null }) {
    const { culture } = useViewer();
    const w = words(culture);
    if (!netSales || netSales <= 0 || cost === null || profit === null) return null;
    const costShare = Math.max(0, Math.min(1, cost / netSales));
    return (
        <div className="flex flex-col gap-1.5">
            <span className="relative flex h-3 overflow-hidden rounded-full bg-hover">
                <GrowBar share={costShare} className="rounded-none bg-last-year" />
                <GrowBar share={1 - costShare} className="rounded-none bg-this-year" from="right" delay={0.1} />
            </span>
            <span className="flex justify-between gap-3 text-100 leading-100 text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-last-year" />{w.partCost} {formatShare(costShare, culture)}</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-this-year" />{w.partMargin} {formatShare(margin, culture)}</span>
            </span>
        </div>
    );
}

/** The open balance as one bar in its four age bands, from the youngest to the oldest. */
function AgeBands({ bands }: { bands: { label: string; value: number | null; color: string }[] }) {
    const { culture } = useViewer();
    const reduce = useReducedMotion();
    const total = bands.reduce((sum, b) => sum + Math.max(0, b.value ?? 0), 0);
    if (total <= 0) return null;
    return (
        <div className="flex flex-col gap-2 rounded-xl bg-muted/60 px-3.5 py-3">
            <span className="flex h-3 overflow-hidden rounded-full bg-hover">
                {bands.map((b, i) => (
                    <motion.span
                        key={b.label}
                        className={`h-full ${b.color}`}
                        style={{ width: `${(Math.max(0, b.value ?? 0) / total) * 100}%`, originX: 0 }}
                        initial={reduce ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.45, delay: 0.15 + i * 0.08, ease: EASE }}
                    />
                ))}
            </span>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
                {bands.map((b) => (
                    <li key={b.label} className="flex items-center justify-between gap-2 text-100 leading-100">
                        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><span className={`size-2 shrink-0 rounded-full ${b.color}`} />{b.label}</span>
                        <span className="font-numeric font-semibold text-foreground" title={formatEuro(b.value, culture)}>{formatShare(Math.max(0, b.value ?? 0) / total, culture)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * A list of products in a short box that scrolls, one line each: the name, then the quantity where
 * the list has it, then the amount in full, the largest first. The head stays on top while the
 * list scrolls.
 */
function ItemList({ items, valueHead, withPacks }: {
    items: { key: string; name: string | null; packs?: number | null; value: number | null }[];
    valueHead: string;
    withPacks: boolean;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    // Narrow number columns and small type, so most of a product name fits on its one line
    const grid = withPacks ? "grid grid-cols-[minmax(0,1fr)_3.25rem_5.5rem] gap-x-2" : "grid grid-cols-[minmax(0,1fr)_5.5rem] gap-x-2";
    if (items.length === 0) return <p className="rounded-xl bg-muted/60 px-3.5 py-3 text-200 leading-200 text-muted-foreground">–</p>;
    return (
        <div className="max-h-72 overflow-y-auto overscroll-contain rounded-xl bg-muted/60" tabIndex={0}>
            <div className={`${grid} sticky top-0 border-b border-strong-border bg-muted px-3 py-1.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                <span>{w.itemColumn} ({formatWhole(items.length, culture)})</span>
                {withPacks && <span className="text-right">{w.packs}</span>}
                <span className="text-right">{valueHead}</span>
            </div>
            <ul>
                {items.map((item) => (
                    <li key={item.key} className={`${grid} items-baseline border-b border-border px-3 py-1.5 last:border-b-0`}>
                        <span className="truncate text-100 leading-100 text-foreground" title={item.name ?? ""}>{item.name ?? "–"}</span>
                        {withPacks && <span className="text-right font-numeric text-100 leading-100 text-muted-foreground">{formatWhole(item.packs ?? null, culture)}</span>}
                        <span className="text-right font-numeric text-100 leading-100 font-semibold text-emphasis-foreground">{formatEuro(item.value, culture)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The products of one document, read when it is opened: the name, the quantity and the sales in full. */
function InvoiceProducts({ documentNo, period, filters }: { documentNo: string; period: Period; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoFigureDetail.invoiceItems(documentNo, period, filters) });
    if (result.data?.status === "error") return <p role="alert" className="px-3 py-2 text-100 leading-100 text-foreground"><ErrorText message={result.data.error.message} /></p>;
    if (!result.data) return <div className="mx-3 my-2 h-10 animate-pulse rounded-md bg-hover" aria-busy="true" />;
    const products = rowsOf<InvoiceItem>(result.data);
    return (
        <ul className="border-l-2 border-brand/40 bg-card/60 py-1 pr-3 pl-6">
            {products.map((p, i) => (
                <li key={p.item_no ?? i} className="grid grid-cols-[minmax(0,1fr)_3.25rem_5.5rem] items-baseline gap-x-2 py-1">
                    <span className="truncate text-100 leading-100 text-foreground" title={p.description ?? ""}>{p.description ?? "–"}</span>
                    <span className="text-right font-numeric text-100 leading-100 text-muted-foreground" title={w.packs}>{formatWhole(p.packs, culture)}</span>
                    <span className="text-right font-numeric text-100 leading-100 text-foreground">{formatEuro(p.sales, culture)}</span>
                </li>
            ))}
        </ul>
    );
}

/**
 * The invoices and credit memos issued, the latest first, with a search by the document number
 * over a short box that scrolls, one line each: the date and the document number in full, then for
 * Invoices issued the customer, and for Items per invoice the number of products on it, then
 * the sales in full. For Items per invoice a tap on a document opens its products under it, and a
 * second tap closes them. The head counts the documents the search keeps and stays on top while the
 * list scrolls.
 */
function InvoiceList({ invoices, withProducts, period, filters }: {
    invoices: InvoiceIssued[];
    /** Items per invoice: the number of products, and the products under a tap. */
    withProducts: boolean;
    period: Period;
    filters: Filters;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const [search, setSearch] = useState("");
    const [openDoc, setOpenDoc] = useState<string | null>(null);
    const needle = search.trim().toLowerCase();
    const shown = needle ? invoices.filter((inv) => (inv.document_no ?? "").toLowerCase().includes(needle)) : invoices;
    // The document number in full; the customer takes what is left, in small type
    const grid = withProducts
        ? "grid grid-cols-[0.875rem_2.75rem_minmax(0,1fr)_3.25rem_5.5rem] gap-x-2"
        : "grid grid-cols-[2.75rem_7rem_minmax(0,1fr)_5.5rem] gap-x-2";
    const cells = (inv: InvoiceIssued) => (
        <>
            <span className="whitespace-nowrap text-100 leading-100 text-muted-foreground">{formatDate(dayOf(inv.date), culture)}</span>
            <span className={`truncate font-numeric text-100 leading-100 ${withProducts ? "text-foreground" : "text-muted-foreground"}`} title={inv.document_no ?? ""}>{inv.document_no ?? "–"}</span>
            {withProducts
                ? <span className="text-right font-numeric text-100 leading-100 text-muted-foreground">{formatWhole(inv.lines, culture)}</span>
                : <span className="truncate text-100 leading-100 text-foreground" title={inv.name ?? ""}>{inv.name ?? "–"}</span>}
            <span className="text-right font-numeric text-100 leading-100 font-semibold text-emphasis-foreground">{formatEuro(inv.sales, culture)}</span>
        </>
    );

    return (
        <div className="flex flex-col gap-2">
            <label className="flex items-center gap-1.5 rounded-full border border-strong-border px-2.5 py-1 focus-within:ring-2 focus-within:ring-ring">
                <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={w.searchInvoice}
                    aria-label={w.searchInvoice}
                    className="pointer-coarse:-my-1 pointer-coarse:min-h-11 min-w-0 flex-1 bg-transparent text-200 leading-200 text-foreground outline-none placeholder:text-muted-foreground"
                />
            </label>
            <div className="max-h-80 overflow-y-auto overscroll-contain rounded-xl bg-muted/60" tabIndex={0}>
                <div className={`${grid} sticky top-0 z-10 border-b border-strong-border bg-muted px-3 py-1.5 text-100 leading-100 font-semibold text-muted-foreground`}>
                    {withProducts && <span />}
                    <span>{w.dateColumn}</span>
                    <span>{w.documentColumn} ({formatWhole(shown.length, culture)})</span>
                    <span className={withProducts ? "text-right" : ""}>{withProducts ? w.linesColumn : w.customerColumn}</span>
                    <span className="text-right">{w.kpiSales}</span>
                </div>
                {shown.length === 0 ? (
                    <p className="px-3 py-3 text-100 leading-100 text-muted-foreground">{invoices.length === 0 ? "–" : w.noInvoice}</p>
                ) : (
                    <ul>
                        {shown.map((inv, i) => {
                            const key = `${inv.document_no ?? ""}-${i}`;
                            if (!withProducts) {
                                return <li key={key} className={`${grid} items-baseline border-b border-border px-3 py-1.5 last:border-b-0`}>{cells(inv)}</li>;
                            }
                            const isOpen = !!inv.document_no && openDoc === inv.document_no;
                            return (
                                <li key={key} className="border-b border-border last:border-b-0">
                                    <button
                                        type="button"
                                        onClick={() => setOpenDoc(isOpen ? null : inv.document_no)}
                                        aria-expanded={isOpen}
                                        title={w.openInvoice}
                                        className={`pointer-coarse:min-h-11 ${grid} w-full items-baseline px-3 py-1.5 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isOpen ? "bg-hover" : ""}`}
                                    >
                                        <ChevronRight className={`size-3.5 self-center text-muted-foreground transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} aria-hidden="true" />
                                        {cells(inv)}
                                    </button>
                                    {isOpen && inv.document_no && <InvoiceProducts documentNo={inv.document_no} period={period} filters={filters} />}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}

/** A share as a ring that fills from the top, with the share in the middle and its meaning beside it. */
export function Ring({ share, label, sub }: { share: number | null; label: string; sub: string }) {
    const { culture } = useViewer();
    const reduce = useReducedMotion();
    const value = Math.max(0, Math.min(1, share ?? 0));
    return (
        <div className="flex items-center gap-3.5 rounded-xl bg-muted/60 px-3.5 py-3">
            <span className="relative grid size-16 shrink-0 place-items-center">
                <svg viewBox="0 0 36 36" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
                    <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" className="stroke-hover" />
                    <motion.circle
                        cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-this-year"
                        initial={reduce ? false : { pathLength: 0 }}
                        animate={{ pathLength: value }}
                        transition={{ duration: 0.8, delay: 0.2, ease: EASE }}
                    />
                </svg>
                <span className="font-numeric text-100 leading-100 font-bold text-emphasis-foreground">{formatShare(share, culture)}</span>
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-200 leading-200 font-semibold text-foreground">{label}</span>
                <span className="text-100 leading-100 text-muted-foreground">{sub}</span>
            </span>
        </div>
    );
}

/**
 * The side panel of a figure of Other figures on Sales, or of the table of the figures on
 * Items, opened by a tap on its row: the value, how it is
 * calculated in plain words, and what the figure needs beside it, each value a measure of the
 * model. Gross profit shows the calculation for the period and the margin; Product presence the
 * products sold; the payments the calculation of the collection rate and the balance by age; the
 * invoices how many are invoices and how many credit memos, under how it is calculated, and the
 * invoices issued; the returns the products returned; Items per invoice the invoices, each opening its products. It reads the
 * period and the filters of the page. A side panel from a tablet up, a sheet from the bottom on a
 * phone; it slides in and out with the page dimmed behind it, and closes on the cross, on Escape or
 * on a tap outside it. Its queries run only while it is open.
 */
export function FigurePanel({ row, period, filters, sameDaysLabel, onClose }: {
    row: FigureRow | null;
    period: Period;
    filters: Filters;
    sameDaysLabel: string | null;
    onClose: () => void;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const ref = useRef<HTMLDialogElement>(null);

    // The row stays while the panel slides out, so the panel does not empty on its way out
    const [shown, setShown] = useState<FigureRow | null>(row);
    if (row && row !== shown) setShown(row);
    useEffect(() => {
        if (row) return;
        const timer = setTimeout(() => setShown(null), EXIT_MS);
        return () => clearTimeout(timer);
    }, [row]);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (row && !dialog.open) dialog.showModal();
        if (!row && dialog.open) dialog.close();
    }, [row]);

    const result = useSemanticModelQuery({
        connection,
        // An empty query runs nothing: the panel reads only while it is shown
        query: shown ? contosoFigureDetail.query(shown.key, period, filters) : "",
    });
    const detail = rowsOf<FigureDetail>(result.data)[0];
    // The products sold or returned, only while the panel of Product presence or Returns value is shown
    const listed = shown?.key === "products" || shown?.key === "returns" ? shown.key : null;
    const list = useSemanticModelQuery({
        connection,
        query: listed === "products" ? contosoFigureDetail.items(period, filters) : listed === "returns" ? contosoFigureDetail.returnedItems(period, filters) : "",
    });
    // The invoices issued, only while the panel of Invoices issued or of Items per invoice is shown
    const withInvoices = shown?.key === "invoices" || shown?.key === "per_invoice";
    const issued = useSemanticModelQuery({
        connection,
        query: withInvoices ? contosoFigureDetail.invoices(period, filters) : "",
    });
    const invoiceRows = withInvoices && issued.data && issued.data.status !== "error" ? rowsOf<InvoiceIssued>(issued.data) : null;
    const items = !listed || !list.data || list.data.status === "error"
        ? null
        : listed === "products"
            ? rowsOf<ItemSold>(list.data).map((r, i) => ({ key: r.item_no ?? String(i), name: r.description, packs: r.packs, value: r.sales }))
            : rowsOf<ItemReturned>(list.data).map((r, i) => ({ key: r.item_no ?? String(i), name: r.description, value: returned(r.returns) }));
    const sameDays = sameDaysLabel ?? "";
    const lines = shown && detail ? linesOf(shown.key, detail, culture, sameDays) : null;
    const lastSale = detail ? dayOf(detail.last_sale) : null;
    const filtered = Object.values(filters).some((values) => values.length > 0);

    return (
        <dialog
            ref={ref}
            aria-label={shown?.title}
            onClose={onClose}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className={[
                "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-2xl",
                // Slides up on a phone and in from the right from a tablet up, and back out on close
                "transition-[translate,display,overlay] transition-discrete duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
                "max-md:translate-y-full max-md:open:translate-y-0 max-md:starting:open:translate-y-full",
                "md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-h-dvh md:w-[28rem] md:rounded-none md:rounded-l-2xl",
                "md:translate-x-full md:open:translate-x-0 md:starting:open:translate-x-full",
                // The page behind dims in step with the panel
                "backdrop:bg-black/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-300",
                "open:backdrop:bg-black/40 starting:open:backdrop:bg-black/0",
                "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
            ].join(" ")}
        >
            {shown && (
                <div className="flex flex-col gap-5 p-5">
                    {/* The grip of the sheet on a phone */}
                    <span className="mx-auto -mt-2 h-1 w-10 rounded-full bg-strong-border md:hidden" aria-hidden="true" />
                    <header className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-brand-foreground"><shown.icon className="size-4.5" aria-hidden="true" /></span>
                            <div className="min-w-0">
                                <h2 className="truncate text-300 leading-300 font-bold text-emphasis-foreground">{shown.title}</h2>
                                <p className="text-100 leading-100 text-muted-foreground">
                                    {formatDate(period.from, culture)} – {formatDate(period.to, culture, true)}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={w.close}
                            className="grid size-8 pointer-coarse:size-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    </header>

                    <Section order={0}>
                        <p className="font-numeric text-hero-900 leading-hero-900 font-bold tracking-tight text-emphasis-foreground" title={shown.full}>{shown.value}</p>
                        {shown.note && <p className="-mt-1 text-200 leading-200 text-muted-foreground">{shown.note}</p>}
                    </Section>

                    <Section title={w.figureHow} order={1}>
                        <HowText text={w[FIGURE_DESCRIPTION[shown.key]]} />
                        {/* The count of Invoices issued split into invoices and credit memos */}
                        {shown.key === "invoices" && detail && (
                            <Lines lines={[
                                { label: w.docInvoices, value: formatWhole(n(detail.invoice_docs), culture) },
                                { label: w.docCreditMemos, value: formatWhole(n(detail.credit_memo_docs), culture), sign: "+" },
                                { label: w.kpiInvoices, value: formatWhole(n(detail.invoices), culture), sign: "=", strong: true },
                            ]} />
                        )}
                    </Section>

                    {result.data?.status === "error" ? (
                        <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={result.data.error.message} /></p>
                    ) : !lines || !detail ? (
                        <div className="flex flex-col gap-3" aria-busy="true">
                            <div className="h-24 animate-pulse rounded-xl bg-hover" />
                            <div className="h-20 animate-pulse rounded-xl bg-hover" />
                        </div>
                    ) : (
                        <>
                            {lines.parts.length > 0 && (
                                <Section title={w.figureParts} order={2}>
                                    <Lines lines={lines.parts} />
                                    {shown.key === "gross_profit" && (
                                        <ProfitSplit netSales={n(detail.net_sales)} cost={n(detail.cost)} profit={n(detail.gross_profit)} margin={n(detail.margin)} />
                                    )}
                                    {shown.key === "payments" && (
                                        <Ring share={n(detail.collection_rate)} label={w.partCollectionRate} sub={w.partCollectionFormula} />
                                    )}
                                </Section>
                            )}

                            {listed && (
                                <Section title={listed === "products" ? w.figureItemsSold : w.figureItemsReturned} order={2}>
                                    {list.data?.status === "error" ? (
                                        <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={list.data.error.message} /></p>
                                    ) : !items ? (
                                        <div className="h-40 animate-pulse rounded-xl bg-hover" aria-busy="true" />
                                    ) : (
                                        <ItemList items={items} valueHead={listed === "products" ? w.kpiSales : w.kpiReturns} withPacks={listed === "products"} />
                                    )}
                                </Section>
                            )}

                            {withInvoices && (
                                <Section title={shown.key === "invoices" ? w.figureInvoicesIssued : w.figureInvoiceProducts} order={2}>
                                    {issued.data?.status === "error" ? (
                                        <p role="alert" className="text-200 leading-200 text-foreground"><ErrorText message={issued.data.error.message} /></p>
                                    ) : !invoiceRows ? (
                                        <div className="h-40 animate-pulse rounded-xl bg-hover" aria-busy="true" />
                                    ) : (
                                        <InvoiceList key={shown.key} invoices={invoiceRows} withProducts={shown.key === "per_invoice"} period={period} filters={filters} />
                                    )}
                                </Section>
                            )}

                            {shown.key === "payments" && (
                                <Section title={w.figureAge} order={3}>
                                    <AgeBands bands={[
                                        { label: w.band0to30, value: n(detail.band_0_30), color: "bg-good/70" },
                                        { label: w.band31to60, value: n(detail.band_31_60), color: "bg-this-year/60" },
                                        { label: w.band61to90, value: n(detail.band_61_90), color: "bg-signal/70" },
                                        { label: w.bandOver90, value: n(detail.band_over_90), color: "bg-bad/75" },
                                    ]} />
                                </Section>
                            )}

                            {lines.context.length > 0 && (
                                <Section title={w.figureContext} order={3}>
                                    <Lines lines={lines.context} />
                                </Section>
                            )}
                        </>
                    )}

                    <footer className="border-t border-border pt-3 text-100 leading-100 text-muted-foreground">
                        {w.lastSaleInData}: {formatDate(lastSale, culture, true)}
                        {filtered && <span className="block">{w.filtersApply}</span>}
                    </footer>
                </div>
            )}
        </dialog>
    );
}
