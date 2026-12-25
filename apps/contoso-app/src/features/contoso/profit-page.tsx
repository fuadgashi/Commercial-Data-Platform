import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, BadgePercent, ChevronRight, Coins, Package, Shuffle, Tags, X, type LucideIcon } from "lucide-react";

import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatDate, formatEuro, formatMonth, formatMonthLetter, formatShare, formatShortEuro, formatWhole, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, contosoProfit } from "@/queries";
import { filtersItems, type Filters } from "@/queries/contoso/filters";
import type { Period } from "@/queries/contoso/period";
import type { Driver, ProfitDrivers, ProfitKpis, ProfitMonth, ProfitRow, RowKind } from "@/queries/contoso/profit";
import { HowText } from "./figure-panel";
import { Block, ProductMovers, SidePanel } from "./partners-page";
import { Bars, Dot, QueryError, Skeleton } from "./parts";
import { PeriodBar } from "./period-picker";
import { Switch } from "./retailers";

const CARD = "flex min-w-0 flex-col gap-4 rounded-card border border-border bg-card p-5";
const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
const NOTE = "text-100 leading-100 text-muted-foreground";

/** What a rise means: good for the sales, the profit and the margin, bad for the cost and the discount. */
type Rise = "good" | "bad";

function toneOf(value: number, rise: Rise): string {
    if (value === 0) return "text-muted-foreground";
    return value > 0 === (rise === "good") ? "text-good" : "text-bad";
}

/** The change of an amount or a share in percent; a dash when the same days last year hold nothing above zero, as a percent of returns says nothing. */
export function Percent({ value, base, rise = "good" }: { value: number | null; base: number | null; rise?: Rise }) {
    const { culture } = useViewer();
    if (value === null || base === null || base <= 0) return <span className="text-muted-foreground">–</span>;
    return <span className={`font-numeric font-semibold whitespace-nowrap ${toneOf(value, rise)}`}>{formatChange(value, culture)}</span>;
}

/** The box with a description that a part of the page shows under the pointer. */
const TIP = "pointer-events-none z-10 rounded-xl border border-strong-border bg-card px-3.5 py-2.5 text-200 leading-200 text-foreground shadow-container-16";

/**
 * A figure on a tinted tile, with its change beside it and last year under it. Under the pointer a box
 * says what the figure shows (`tip`), from the right edge of the tile for a tile at the end of its row
 * (`end`). With `onOpen`, a tap opens the side panel of the card, as a tap beside the tile does.
 */
export function Figure({ label, value, note, tip, end, onOpen, children }: { label: string; value: string; note: string; tip?: string; end?: boolean; onOpen?: () => void; children?: ReactNode }) {
    return (
        <div onClick={onOpen} className={`group relative z-[1] grid min-w-0 content-start gap-1 rounded-xl bg-muted/60 px-3 py-2.5 hover:z-[2] ${onOpen ? "cursor-pointer hover:bg-muted" : ""}`}>
            <p className="text-100 leading-100 font-semibold text-muted-foreground">{label}</p>
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-100 leading-100">
                <span className="font-numeric text-400 leading-400 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground min-[1700px]:text-500 min-[1700px]:leading-500">{value}</span>
                {children}
            </p>
            <p className={`font-numeric ${NOTE}`}>{note}</p>
            {tip && <span role="tooltip" className={`${TIP} invisible absolute top-full mt-1.5 w-60 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 motion-reduce:transition-none ${end ? "right-0" : "left-0"}`}>{tip}</span>}
        </div>
    );
}

/** The title of a card that opens a side panel: the whole card takes the tap. */
export function OpenTitle({ title, onOpen }: { title: string; onOpen: () => void }) {
    return (
        <h2 className={TITLE}>
            <button
                type="button"
                onClick={onOpen}
                aria-haspopup="dialog"
                className="flex w-full items-center justify-between gap-3 text-left outline-none after:absolute after:inset-0 after:cursor-pointer after:rounded-card hover:after:bg-hover focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
                {title}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
        </h2>
    );
}

// ---------------------------------------------------------------------------------------------
// The side panels

/** The figure at the top of a side panel with its change, then How it is calculated in plain words. */
export function PanelTop({ value, change, how }: { value: string; change: ReactNode; how: string }) {
    const { culture } = useViewer();
    const w = words(culture);
    return (
        <>
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-200 leading-200 text-muted-foreground">
                <span className="font-numeric text-500 leading-500 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground">{value}</span>
                <span>{change} {w.against} {new Date().getFullYear() - 1}</span>
            </p>
            <Block title={w.figureHow}><HowText text={how} /></Block>
        </>
    );
}

interface Line {
    label: string;
    sign?: "−" | "+" | "=";
    value: string;
    prior: string;
    change: ReactNode;
}

const LINE_GRID = "grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] gap-x-3";

/** The lines of a calculation, each with its sign, the period with the change under it, and the same days last year; a total in bold. */
export function Calculation({ lines }: { lines: Line[] }) {
    const { culture } = useViewer();
    const w = words(culture);
    const year = new Date().getFullYear();
    return (
        <Block title={w.figureParts}>
            <div className="rounded-xl bg-muted/60 px-3.5 py-2 text-right text-200 leading-200">
                <div className={`${LINE_GRID} py-1 text-100 leading-100 font-semibold text-muted-foreground`}>
                    <span />
                    <span className="inline-flex items-center justify-end gap-1"><Dot series="this" />{year}</span>
                    <span className="inline-flex items-center justify-end gap-1" title={w.sameDaysHint}><Dot series="last" />{year - 1}</span>
                </div>
                {lines.map((l) => {
                    const part = l.sign === "−" || l.sign === "+";
                    return (
                        <div key={l.label} className={`${LINE_GRID} border-t py-2 ${l.sign === "=" ? "border-strong-border" : "border-border"}`}>
                            <span className={`flex min-w-0 gap-1.5 text-left ${part ? "text-muted-foreground" : "font-semibold text-foreground"}`}>
                                <span className="w-3 shrink-0 text-center" aria-hidden="true">{l.sign}</span>
                                <span>{l.label}</span>
                            </span>
                            <span className="grid content-start font-numeric whitespace-nowrap">
                                <span className={part ? "text-foreground" : "font-semibold text-emphasis-foreground"}>{l.value}</span>
                                <span className="text-100 leading-100">{l.change}</span>
                            </span>
                            <span className="font-numeric whitespace-nowrap text-foreground">{l.prior}</span>
                        </div>
                    );
                })}
            </div>
        </Block>
    );
}

/** The days of the period, as the line under the title of a side panel. */
function periodText(period: Period, culture: string): string {
    return `${formatDate(period.from, culture)} – ${formatDate(period.to, culture, true)}`;
}

// ---------------------------------------------------------------------------------------------
// From sales to profit

/**
 * From sales to profit: the net sales, the cost of the goods, the gross profit and the margin as four
 * tiles, each with the same days last year and the change. A tap opens the side panel with how the
 * profit is calculated and the calculation line by line, from the sales at list price to the margin.
 */
function ProfitCard({ k, period }: { k: ProfitKpis; period: Period }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [open, setOpen] = useState(false);
    const lastYear = new Date().getFullYear() - 1;
    const euro = (v: number | null) => formatEuro(v, culture);
    const share = (v: number | null) => formatShare(v, culture);
    const net = <Percent value={k.net_index} base={k.net_prior} />;
    const cost = <Percent value={k.cost_index} base={k.cost_prior} rise="bad" />;
    const profit = <Percent value={k.profit_index} base={k.profit_prior} />;
    const margin = <Percent value={k.margin_index} base={k.margin_prior} />;
    const onOpen = () => setOpen(true);

    return (
        <section className={`relative ${CARD}`} aria-label={w.profitSteps}>
            <OpenTitle title={w.profitSteps} onOpen={onOpen} />
            <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Figure label={w.stepNet} value={euro(k.net)} note={`${lastYear}: ${euro(k.net_prior)}`} tip={w.tipNet} onOpen={onOpen}>{net}</Figure>
                <Figure label={w.stepCost} value={euro(k.cost)} note={`${lastYear}: ${euro(k.cost_prior)}`} tip={w.tipCost} end onOpen={onOpen}>{cost}</Figure>
                <Figure label={w.kpiGrossProfit} value={euro(k.profit)} note={`${lastYear}: ${euro(k.profit_prior)}`} tip={w.descGrossProfit} onOpen={onOpen}>{profit}</Figure>
                <Figure label={w.partMargin} value={share(k.margin)} note={`${lastYear}: ${share(k.margin_prior)}`} tip={w.tipMargin} end onOpen={onOpen}>{margin}</Figure>
            </div>
            <SidePanel open={open} title={w.kpiGrossProfit} subtitle={periodText(period, culture)} onClose={() => setOpen(false)}>
                <PanelTop value={euro(k.profit)} change={profit} how={w.howProfit} />
                <Calculation
                    lines={[
                        { label: w.stepList, value: euro(k.list), prior: euro(k.list_prior), change: <Percent value={k.list_index} base={k.list_prior} /> },
                        { label: w.stepDiscount, sign: "−", value: euro(k.invoice_discount), prior: euro(k.invoice_discount_prior), change: <Percent value={k.invoice_discount_index} base={k.invoice_discount_prior} rise="bad" /> },
                        { label: w.stepNet, sign: "=", value: euro(k.net), prior: euro(k.net_prior), change: net },
                        { label: w.stepCost, sign: "−", value: euro(k.cost), prior: euro(k.cost_prior), change: cost },
                        { label: w.kpiGrossProfit, sign: "=", value: euro(k.profit), prior: euro(k.profit_prior), change: profit },
                        { label: w.partMargin, value: share(k.margin), prior: share(k.margin_prior), change: margin },
                    ]}
                />
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// Why the profit moved

const DRIVER_ICON: Record<Driver, LucideIcon> = { volume: Package, mix: Shuffle, list: Tags, discount: BadgePercent, cost: Coins };

/**
 * Why the profit moved: the change beside the title; two tiles, the factor that did the most in its
 * direction and the one that did the most against it; then the model's five factors, each with its icon
 * and a bar from the middle, a fall to the left in red and a rise to the right in green. A factor
 * under the pointer, or with the focus after a tap, shows in a box what it did and how it is calculated.
 */
function DriversCard({ period, filters }: { period: Period; filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const result = useSemanticModelQuery({ connection, query: contosoProfit.driversQuery(period, filters) });
    const d = rowsOf<ProfitDrivers>(result.data)[0];
    const signed = (v: number) => `${v > 0 ? "+" : ""}${formatEuro(v, culture)}`;
    const compared = d !== undefined && d.volume !== null;
    const change = d?.change ?? 0;
    const bySize = compared ? contosoProfit.DRIVERS.map((key) => ({ key, value: d[key] ?? 0 })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)) : [];
    const max = Math.max(1, ...bySize.map((r) => Math.abs(r.value)));
    const tiles = [
        { label: w.mainReason, driver: bySize.find((r) => r.value * change > 0) },
        { label: w.heldBack, driver: bySize.find((r) => r.value * change < 0) },
    ];

    return (
        <section className={CARD} aria-label={w.profitWhy}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className={TITLE}>{w.profitWhy}</h2>
                {compared && (
                    <p className="text-200 leading-200 text-muted-foreground" title={w.driversNote}>
                        {change === 0 ? w.profitSame : change > 0 ? w.profitRose : w.profitFell}
                        {change !== 0 && <span className={`ml-2 font-numeric text-400 leading-400 font-bold whitespace-nowrap ${toneOf(change, "good")}`}>{signed(change)}</span>}
                    </p>
                )}
            </div>
            {result.data?.status === "error" ? (
                <QueryError message={result.data.error.message} />
            ) : !result.data ? (
                <Skeleton className="h-64" />
            ) : !compared ? (
                <p className="text-200 leading-200 text-muted-foreground">{w.noDrivers}</p>
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-2.5">
                        {tiles.map(({ label, driver }) => (
                            <div key={label} className={`grid min-w-0 content-start gap-0.5 rounded-xl border-l-[3px] bg-muted/60 px-3 py-2 ${!driver ? "border-strong-border" : driver.value > 0 ? "border-good" : "border-bad"}`}>
                                <p className={NOTE}>{label}</p>
                                <p className="truncate text-300 leading-300 font-semibold text-emphasis-foreground">{driver ? w.driver[driver.key].name : "–"}</p>
                            </div>
                        ))}
                    </div>
                    <ul className="-mx-2 grid flex-1 content-around gap-0.5">
                        {contosoProfit.DRIVERS.map((key) => {
                            const v = d[key] ?? 0;
                            const Icon = DRIVER_ICON[key];
                            const text = w.driver[key];
                            return (
                                <li
                                    key={key}
                                    tabIndex={0}
                                    aria-describedby={`driver-${key}`}
                                    className="group relative grid cursor-help grid-cols-[1.75rem_minmax(0,1.1fr)_minmax(0,1fr)_5.75rem] items-center gap-x-2.5 rounded-lg px-2 py-1 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <span className="grid size-7 place-items-center rounded-lg bg-muted text-brand-foreground"><Icon className="size-3.5" aria-hidden="true" /></span>
                                    <span className="text-200 leading-200 font-semibold text-foreground">{text.name}</span>
                                    <span className="relative block h-2 rounded-full bg-muted" aria-hidden="true">
                                        {v !== 0 && <span className={`absolute inset-y-0 ${v < 0 ? "rounded-l-full bg-bad" : "rounded-r-full bg-good"}`} style={{ [v < 0 ? "right" : "left"]: "50%", width: `${(Math.abs(v) / max) * 50}%`, minWidth: 2 }} />}
                                    </span>
                                    <span className={`text-right font-numeric text-200 leading-200 font-semibold whitespace-nowrap ${toneOf(v, "good")}`}>{signed(v)}</span>
                                    <span
                                        id={`driver-${key}`}
                                        role="tooltip"
                                        className={`${TIP} invisible absolute inset-x-2 bottom-full mb-1 grid gap-1 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus:visible group-focus:opacity-100 motion-reduce:transition-none`}
                                    >
                                        {v !== 0 && <span className="font-semibold text-foreground">{v > 0 ? text.up : text.down}</span>}
                                        <span className={NOTE}>{text.how}</span>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The months

type Month = Omit<ProfitMonth, "year_month_key">;

const NO_MONTH: Month = { profit: null, profit_prior: null, profit_index: null, margin: null, margin_prior: null, margin_index: null };

/**
 * Profit by month: the 12 months of this year, the gross profit as a bar inside the wider bar of the
 * same month last year, on the scale on the left. Two tiles
 * over the chart show one month, its profit and its margin, each over last year's, with the marks of the
 * bars as the legend and the month in the label: this month, or the month under the pointer, the tap or,
 * once the chart has the focus, the arrow keys. A tile under the pointer says in a box what it shows.
 */
function MonthsCard({ filters }: { filters: Filters }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [at, setAt] = useState<number | null>(null);
    const result = useSemanticModelQuery({ connection, query: contosoProfit.monthsQuery(filters) });
    const today = new Date();
    const year = today.getFullYear();
    const byKey = new Map(rowsOf<ProfitMonth>(result.data).map((m) => [m.year_month_key, m]));
    const months: Month[] = Array.from({ length: 12 }, (_, i) => byKey.get(year * 100 + i + 1) ?? NO_MONTH);
    const shown = at ?? today.getMonth();
    const m = months[shown];
    const name = (i: number) => formatMonth(new Date(year, i, 1), culture);
    const letter = (i: number) => formatMonthLetter(new Date(year, i, 1), culture);

    const profits = months.flatMap((q) => [q.profit ?? 0, q.profit_prior ?? 0]);
    const top = Math.max(1, ...profits);
    const low = Math.min(0, ...profits);
    const bar = (v: number) => ({ bottom: `${((Math.min(0, v) - low) / (top - low)) * 100}%`, height: `${(Math.abs(v) / (top - low)) * 100}%` });

    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setAt(Math.min(11, Math.max(0, shown + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const tile = (label: ReactNode, value: string, prior: ReactNode, tip: string, end: boolean, change: ReactNode) => (
        <div className="group relative grid min-w-0 content-start gap-0.5 rounded-xl bg-muted/60 px-3 py-2">
            <p className="flex items-center gap-1.5 text-100 leading-100 font-semibold text-muted-foreground">{label} · {name(shown)} {year}</p>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="flex flex-wrap items-baseline gap-x-1.5 text-100 leading-100">
                    <span className="font-numeric text-400 leading-400 font-bold tracking-tight whitespace-nowrap text-emphasis-foreground">{value}</span>
                    {change}
                </p>
                <p className={`flex items-center gap-1.5 font-numeric whitespace-nowrap max-sm:w-full ${NOTE}`}>{prior}</p>
            </div>
            <span role="tooltip" className={`${TIP} invisible absolute top-full mt-1.5 w-60 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 motion-reduce:transition-none ${end ? "right-0" : "left-0"}`}>{tip}</span>
        </div>
    );

    return (
        <section className={CARD} aria-label={w.profitMonths}>
            <h2 className={TITLE}>{w.profitMonths}</h2>
            {result.data?.status === "error" ? (
                <QueryError message={result.data.error.message} />
            ) : !result.data ? (
                <Skeleton className="h-64" />
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-2.5" aria-live="polite">
                        {tile(<><Dot series="this" />{w.profitShort}</>, formatEuro(m.profit, culture), <><Dot series="last" />{year - 1}: {formatEuro(m.profit_prior, culture)}</>, w.descGrossProfit, false, <Percent value={m.profit === null ? null : m.profit_index} base={m.profit_prior} />)}
                        {tile(w.marginShort, formatShare(m.margin, culture), <><Dot series="last" />{year - 1}: {formatShare(m.margin_prior, culture)}</>, w.tipMargin, true, <Percent value={m.margin === null ? null : m.margin_index} base={m.margin_prior} />)}
                    </div>
                    <div
                        tabIndex={0}
                        role="img"
                        aria-label={months.map((q, i) => `${name(i)}: ${formatEuro(q.profit, culture)}, ${formatShare(q.margin, culture)}; ${year - 1}: ${formatEuro(q.profit_prior, culture)}, ${formatShare(q.margin_prior, culture)}`).join(". ")}
                        onKeyDown={onKey}
                        onBlur={() => setAt(null)}
                        onMouseLeave={() => setAt(null)}
                        className="grid flex-1 grid-cols-[3.75rem_minmax(0,1fr)] grid-rows-[minmax(11rem,1fr)_auto] gap-2 rounded-md text-[0.6875rem] leading-none text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <span className="flex flex-col justify-between text-right font-numeric">
                            <span>{formatShortEuro(top, culture)}</span>
                            <span>{formatShortEuro(low, culture)}</span>
                        </span>
                        <span className="relative block">
                            <span className="absolute inset-0 flex">
                                {months.map((q, i) => (
                                    <span key={i} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} className={`relative flex-1 cursor-pointer rounded-sm ${i === shown ? "bg-hover" : ""}`}>
                                        {q.profit_prior !== null && <span className="absolute inset-x-[12%] rounded-[3px] bg-last-year/70" style={bar(q.profit_prior)} />}
                                        {q.profit !== null && <span className="absolute inset-x-[30%] rounded-[3px] bg-this-year" style={bar(q.profit)} />}
                                    </span>
                                ))}
                            </span>
                            <span className="pointer-events-none absolute inset-x-0 h-px bg-strong-border" style={{ bottom: bar(0).bottom }} />
                        </span>
                        <span />
                        <span className="@container flex">
                            {months.map((_, i) => (
                                <span key={i} className={`flex-1 text-center ${i === shown ? "font-semibold text-foreground" : ""}`}>
                                    <span className="@xs:hidden">{letter(i)}</span>
                                    <span className="hidden @xs:inline">{name(i)}</span>
                                </span>
                            ))}
                        </span>
                    </div>
                </>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The discount

/**
 * Discount: the discount as an amount and as a share of the sales at list price, each with the same days
 * last year. A tap opens the side panel with how the discount is calculated and its two parts, on the
 * invoices and by credit note. A credit note carries no product, so under a filter on the products
 * (`products`) the card and the panel read the discount on the invoices alone.
 */
function DiscountCard({ k, products, period }: { k: ProfitKpis; products: boolean; period: Period }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [open, setOpen] = useState(false);
    const lastYear = new Date().getFullYear() - 1;
    const euro = (v: number | null) => formatEuro(v, culture);
    const amount = (label: string, value: number | null, prior: number | null, index: number | null) => ({
        label, value: euro(value), prior: euro(prior), change: <Percent value={index} base={prior} rise="bad" />,
    });
    const invoice = amount(w.stepDiscount, k.invoice_discount, k.invoice_discount_prior, k.invoice_discount_index);
    const credit = amount(w.discountCredit, k.credit_notes, k.credit_notes_prior, k.credit_notes_index);
    const total = products ? invoice : amount(w.discountTotal, k.discount, k.discount_prior, k.discount_index);
    const [value, prior, index] = products
        ? [k.invoice_share, k.invoice_share_prior, k.invoice_share_index]
        : [k.discount_share, k.discount_share_prior, k.discount_share_index];
    const share = { label: w.discountShare, value: formatShare(value, culture), prior: formatShare(prior, culture), change: <Percent value={index} base={prior} rise="bad" /> };
    const onOpen = () => setOpen(true);

    return (
        <section className={`relative ${CARD}`} aria-label={w.discountHead}>
            <OpenTitle title={w.discountHead} onOpen={onOpen} />
            <div className="grid flex-1 grid-cols-2 gap-2.5">
                <Figure label={total.label} value={total.value} note={`${lastYear}: ${total.prior}`} tip={products ? w.tipDiscountItem : w.tipDiscount} onOpen={onOpen}>{total.change}</Figure>
                <Figure label={share.label} value={share.value} note={`${lastYear}: ${share.prior}`} tip={w.tipShare} end onOpen={onOpen}>{share.change}</Figure>
            </div>
            <SidePanel open={open} title={w.discountHead} subtitle={periodText(period, culture)} onClose={() => setOpen(false)}>
                <PanelTop value={total.value} change={total.change} how={products ? w.howDiscountItem : w.howDiscount} />
                <Calculation lines={products ? [invoice, share] : [invoice, { ...credit, sign: "+" }, { ...total, sign: "=" }, share]} />
            </SidePanel>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// The products and the partners

type SortKey = "net" | "profit" | "profit_prior" | "margin";
type Group = "all" | "below" | "falling";

function inGroup(r: ProfitRow, group: Group): boolean {
    return group === "all" || (group === "below" ? (r.profit ?? 0) < 0 : (r.margin_index ?? 0) < 0);
}

/** The margin of a row with net sales above zero: a loss over more returns than sales would read as a high margin. */
function marginOf(r: ProfitRow): number | null {
    return (r.net ?? 0) > 0 ? r.margin : null;
}

/** The rows by one column, a row without a value last in both directions. */
function sortRows(rows: ProfitRow[], key: SortKey, descending: boolean): ProfitRow[] {
    return [...rows].sort((a, b) => {
        const [x, y] = key === "margin" ? [marginOf(a), marginOf(b)] : [a[key], b[key]];
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
        return descending ? y - x : x - y;
    });
}

/** The columns of numbers share one width: two on a phone, four from a tablet up. */
const TABLE_GRID = "grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-3 max-sm:grid-cols-2 max-sm:gap-y-1 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_repeat(4,6rem)]";

/**
 * The rows of one kind, the largest gross profit first: the name over the bars of the gross profit of
 * both years, then the net sales, the gross profit, the gross profit of the same days last year with the
 * change against it, on a phone under this year's, and the margin with its change. A switch keeps the rows with a gross profit
 * below zero or those whose margin fell. A tap on the head of a column orders by it, a tap on a row chooses the row.
 */
function ProfitTable({ kind, period, filters, chosen, onChoose }: { kind: RowKind; period: Period; filters: Filters; chosen: string | null; onChoose: (name: string | null) => void }) {
    const { culture } = useViewer();
    const w = words(culture);
    const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "profit", descending: true });
    const [group, setGroup] = useState<Group>("all");
    const result = useSemanticModelQuery({ connection, query: contosoProfit.tableQuery(kind, period, filters) });
    const rows = useMemo(() => rowsOf<ProfitRow>(result.data), [result.data]);
    const shown = useMemo(() => sortRows(rows.filter((r) => inGroup(r, group)), sort.key, sort.descending), [rows, group, sort]);
    if (result.data?.status === "error") return <QueryError message={result.data.error.message} />;
    if (!result.data) return <Skeleton className="h-80" />;

    const max = Math.max(1, ...rows.flatMap((r) => [r.profit ?? 0, r.profit_prior ?? 0]));
    const year = new Date().getFullYear();
    const euro = (v: number | null) => formatEuro(v, culture);
    const option = (id: Group, label: string) => ({ id, label, count: formatWhole(rows.filter((r) => inGroup(r, id)).length, culture) });
    const head = (key: SortKey, label: ReactNode, hint: string, wide?: boolean) => {
        const active = sort.key === key;
        const Arrow = active && !sort.descending ? ArrowUp : ArrowDown;
        return (
            <button
                type="button"
                onClick={() => setSort({ key, descending: active ? !sort.descending : true })}
                title={hint}
                className={`pointer-coarse:min-h-11 ${wide ? "hidden sm:inline-flex" : "inline-flex"} items-center justify-end gap-1 rounded text-right outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}
            >
                {active && <Arrow className="size-3 shrink-0" aria-hidden="true" />}
                {label}
            </button>
        );
    };

    return (
        <>
            <div>
                <Switch<Group> label={w.filters} value={group} onChange={setGroup} options={[option("all", w.rowsAll), option("below", w.rowsBelow), option("falling", w.rowsFalling)]} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
                <div className={`${TABLE_GRID} overflow-hidden border-b border-strong-border px-1 pb-1.5 [scrollbar-gutter:stable] text-100 leading-100 font-semibold text-muted-foreground`}>
                    <span>{kind === "item" ? w.itemColumn : w.filterPartner}</span>
                    {head("net", w.stepNet, w.partNetSales, true)}
                    {head("profit", <><Dot series="this" />{w.profitShort} {year}</>, w.descGrossProfit)}
                    {head("profit_prior", <><Dot series="last" />{w.profitShort} {year - 1}</>, w.sameDaysHint, true)}
                    {head("margin", w.marginShort, w.hintMargin)}
                </div>
                <ul className="max-h-[32rem] min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] min-[1400px]:max-h-none min-[1400px]:flex-1">
                    {shown.map((r) => {
                        const name = r.name ?? w.filterBlank;
                        const isChosen = chosen !== null && chosen === r.name;
                        const change = <Percent value={r.profit === null ? null : r.profit_index} base={r.profit_prior} />;
                        const hover = [
                            name,
                            `${w.stepNet}: ${euro(r.net)} (${year - 1}: ${euro(r.net_prior)})`,
                            `${w.kpiGrossProfit}: ${euro(r.profit)} (${year - 1}: ${euro(r.profit_prior)})`,
                            `${w.partMargin}: ${formatShare(marginOf(r), culture)} (${year - 1}: ${formatShare(r.margin_prior, culture)})`,
                        ].join("\n");
                        return (
                            <li key={name} className="border-b border-border">
                                <button
                                    type="button"
                                    aria-pressed={isChosen}
                                    disabled={r.name === null}
                                    onClick={() => onChoose(isChosen ? null : r.name)}
                                    title={hover}
                                    className={`pointer-coarse:min-h-11 ${TABLE_GRID} w-full rounded-lg px-1 py-2.5 text-right text-200 leading-200 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${isChosen ? "bg-muted shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-hover"}`}
                                >
                                    <span className="grid min-w-0 gap-y-1 text-left">
                                        <span className={`truncate ${isChosen ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"}`}>{name}</span>
                                        <Bars f={{ sales: r.profit, prior: r.profit_prior }} max={max} withPlan={false} open={isChosen} />
                                    </span>
                                    <span className="hidden font-numeric whitespace-nowrap text-foreground sm:block">{euro(r.net)}</span>
                                    <span className="grid font-numeric whitespace-nowrap">
                                        <span className={`font-semibold ${(r.profit ?? 0) < 0 ? "text-bad" : "text-emphasis-foreground"}`}>{euro(r.profit)}</span>
                                        <span className="text-[10px] leading-3 text-muted-foreground sm:hidden">{year - 1}: {euro(r.profit_prior)}</span>
                                        <span className="text-[10px] leading-3 sm:hidden">{change}</span>
                                    </span>
                                    <span className="hidden font-numeric whitespace-nowrap text-foreground sm:grid">
                                        {euro(r.profit_prior)}
                                        <span className="text-[10px] leading-3">{change}</span>
                                    </span>
                                    <span className="grid font-numeric whitespace-nowrap text-foreground">
                                        {formatShare(marginOf(r), culture)}
                                        <span className="text-[10px] leading-3"><Percent value={marginOf(r) === null ? null : r.margin_index} base={r.margin_prior} /></span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                    {shown.length === 0 && <li className="py-3 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
                </ul>
            </div>
        </>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Contoso → Profit: how Contoso's own sales become gross profit and what moved it against the same
 * days last year (`queries/contoso/profit.ts`). The period bar and the filters of Contoso apply. From
 * 1400px wide in three rows: the figures of the profit beside the discount, the months beside the
 * factors, and the table of the products or the partners beside those that moved the profit the most;
 * below 1400px one under the other. A tap on the profit or on the discount opens its side panel. A tap on a row of the table chooses
 * the product or the partner: every other part reads it alone, and the table keeps every row. A new
 * period, new filters or the other kind of rows clear the choice.
 */
export function ContosoProfitPage() {
    const { culture } = useViewer();
    const w = words(culture);
    const { period, filters, setPeriod } = useContoso();
    const [kind, setKind] = useState<RowKind>("item");
    const [held, setHeld] = useState<{ name: string | null; filters: Filters; period: Period }>({ name: null, filters, period });
    const chosen = held.filters === filters && held.period === period ? held.name : null;
    const choose = (name: string | null) => setHeld({ name, filters, period });
    // Every part but the table reads the chosen product or partner alone
    const scoped = useMemo<Filters>(() => (chosen === null ? filters : { ...filters, [kind]: [chosen] }), [filters, chosen, kind]);
    // The partners move a chosen product; the products move everything else
    const movers: RowKind = chosen !== null && kind === "item" ? "partner" : "item";
    const moversTitle = movers === "item" ? w.itemsWhoMoved : w.partnersWhoMoved;

    const kpis = useSemanticModelQuery({ connection, query: contosoProfit.kpisQuery(period, scoped) });
    const k = rowsOf<ProfitKpis>(kpis.data)[0];
    const waiting = kpis.data?.status === "error" ? <QueryError message={kpis.data.error.message} /> : <Skeleton className="h-36" />;
    const row = "grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <div className={`flex flex-wrap items-center gap-3 ${chosen === null ? "max-lg:hidden" : ""}`}>
                <PeriodBar period={period} onChange={setPeriod} />
                {chosen !== null && (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-signal/10 py-1 pr-1 pl-3 text-200 leading-200 font-semibold text-signal">
                        <span className="truncate">{kind === "item" ? w.itemColumn : w.filterPartner}: {chosen}</span>
                        <button type="button" onClick={() => choose(null)} aria-label={w.clearFilters} title={w.clearFilters} className="pointer-coarse:size-11 grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-signal/15 focus-visible:ring-2 focus-visible:ring-ring">
                            <X className="size-3.5" aria-hidden="true" />
                        </button>
                    </span>
                )}
            </div>

            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                {k ? <ProfitCard k={k} period={period} /> : waiting}
                {k ? <DiscountCard k={k} products={filtersItems(scoped)} period={period} /> : kpis.data?.status === "error" ? null : waiting}
            </div>
            <div className={row}>
                <MonthsCard filters={scoped} />
                <DriversCard period={period} filters={scoped} />
            </div>
            <div className={row}>
                <section className={`${CARD} min-[1400px]:h-[28rem]`} aria-label={w.profitBy}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className={TITLE}>{w.profitBy}</h2>
                            <p className={NOTE}>{w.pickRow}</p>
                        </div>
                        <Switch<RowKind>
                            label={w.profitBy}
                            value={kind}
                            onChange={(next) => {
                                setKind(next);
                                choose(null);
                            }}
                            options={[{ id: "item", label: w.tabItems }, { id: "partner", label: w.tabPartners }]}
                        />
                    </div>
                    <ProfitTable key={kind} kind={kind} period={period} filters={filters} chosen={chosen} onChoose={choose} />
                </section>
                <section className={CARD} aria-label={moversTitle}>
                    <h2 className={TITLE}>{moversTitle}</h2>
                    <ProductMovers roomy query={contosoProfit.moversQuery(movers, period, scoped)} empty={w.noMovers} />
                </section>
            </div>
        </div>
    );
}
