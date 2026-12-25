import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, X } from "lucide-react";

import { Percent } from "@/features/contoso/profit-page";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatChange, formatEuro, formatWhole } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, planOverview } from "@/queries";
import type { Figures, RowKind, RowScope } from "@/queries/plan/overview";
import { DataSetSwitch } from "./data-set-switch";
import { GapsCard, type Chip } from "./gaps-card";
import { MonthsChart } from "./months-chart";
import { CARD, NOTE, TITLE, usePlanDataSet, useWords, waiting } from "./shared";

// ---------------------------------------------------------------------------------------------
// The year

/**
 * The year against the plan: the sales of this year large, with the change against the plan to date said as ahead or behind; then
 * one line for each figure on one scale, its name on the left, its bar and its amount on the right, and its change where
 * it has one: the sales against the plan to date, the plan to date, the expected year-end against the plan of the year,
 * the plan of the year, and last year's same days with the sales' change against them. The bar of the sales is the
 * strongest, the expected year-end goes on from the sales in a lighter shade, and a thin line at the plan to date runs
 * down every bar, so a bar short of it is plain to see. Each line says on hover how it is counted.
 * On a narrow card each bar stands on a line of its own under the name and the amount.
 */
function YearCard({ f }: { f: Figures }) {
    const { culture, t } = useWords();
    const euro = (v: number | null) => formatEuro(v, culture);
    const scale = Math.max(1, f.plan ?? 0, f.projected ?? 0, f.actual ?? 0, f.prior ?? 0);
    const pct = (v: number | null) => (Math.max(0, v ?? 0) / scale) * 100;
    const tone = f.index === null || f.index === 0 ? "text-muted-foreground" : f.index > 0 ? "text-good" : "text-bad";
    const line = (label: string, tip: string, value: number | null, bar: ReactNode, change?: ReactNode, strong?: boolean) => (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-x-3 gap-y-2 py-2 text-200 leading-200 @md:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_7.5rem_4.5rem] @md:py-1.5" title={tip}>
            <span className={strong ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</span>
            <span className="relative order-last col-span-3 block h-3 rounded-full bg-muted @md:order-none @md:col-span-1">{bar}</span>
            <span className={`text-right font-numeric whitespace-nowrap ${strong ? "font-bold text-emphasis-foreground" : "font-semibold text-foreground"}`}>{euro(value)}</span>
            <span className="text-right text-100 leading-100">{change}</span>
        </div>
    );
    const fill = (v: number | null, color: string, from = 0) => <span className={`absolute inset-y-0 rounded-full ${color}`} style={{ left: `${from}%`, width: `${Math.max(0, pct(v) - from)}%` }} />;
    const mark = f.plan_to_date === null ? null : <span className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-plan" style={{ left: `${pct(f.plan_to_date)}%` }} aria-hidden="true" />;

    return (
        <section className={`@container ${CARD}`} aria-label={t.yearTitle}>
            <h2 className={TITLE}>{t.yearTitle}</h2>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-numeric text-hero-700 leading-hero-700 font-bold tracking-tight text-emphasis-foreground" title={t.tipActual}>{euro(f.actual)}</span>
                {f.index !== null && f.plan_to_date ? (
                    <span className={`text-300 leading-300 font-semibold ${tone}`}>{formatChange(f.index, culture)} {f.index >= 0 ? t.aheadOfPlan : t.behindPlan}</span>
                ) : null}
            </div>
            <div className="grid flex-1 content-center divide-y divide-border">
                {line(t.actual, t.tipActual, f.actual, <>{fill(f.actual, "bg-this-year")}{mark}</>, <Percent value={f.index} base={f.plan_to_date} />, true)}
                {line(t.planToDate, t.tipPlanToDate, f.plan_to_date, <>{fill(f.plan_to_date, "bg-plan/70")}{mark}</>)}
                {line(t.projected, t.tipProjected, f.projected, <>{fill(f.actual, "bg-this-year/35")}{fill(f.projected, "bg-[repeating-linear-gradient(135deg,var(--color-this-year)_0_3px,transparent_3px_6px)] opacity-60", pct(f.actual))}{mark}</>, <Percent value={f.projected_index} base={f.plan} />)}
                {line(t.planYear, t.tipPlanYear, f.plan, <>{fill(f.plan, "bg-plan/30")}{mark}</>)}
                {line(t.lastYear, t.tipPrior, f.prior, <>{fill(f.prior, "bg-last-year")}{mark}</>, <Percent value={f.growth} base={f.prior} />)}
            </div>
            <p className={`flex items-center gap-1.5 ${NOTE}`}><span className="h-3 w-0.5 rounded-full bg-plan" aria-hidden="true" />{t.markNote}</p>
        </section>
    );
}

// ---------------------------------------------------------------------------------------------
// What it takes

/**
 * What it takes: what is left of the plan of the year, or that it is reached, with the working days left; the need per
 * working day against the pace so far as two bars on one scale; and how many products with a plan are below their plan
 * to date, with a button that shows them in Where the plan falls short lower on the page.
 */
function PaceCard({ f, onShowBelow }: { f: Figures; onShowBelow: () => void }) {
    const { culture, t } = useWords();
    const euro = (v: number | null) => formatEuro(v, culture);
    const scale = Math.max(1, f.daily_need ?? 0, f.daily_pace ?? 0);
    const bar = (label: string, value: number | null, tone: string, tip: string) => (
        <div className="grid gap-1 text-200 leading-200" title={tip}>
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-numeric font-semibold whitespace-nowrap text-emphasis-foreground">{euro(value)}</span>
            </div>
            <span className="block h-2.5 rounded-full bg-muted" aria-hidden="true">
                <span className={`block h-full rounded-full ${tone}`} style={{ width: `${(Math.max(0, value ?? 0) / scale) * 100}%` }} />
            </span>
        </div>
    );

    return (
        <section className={CARD} aria-label={t.paceTitle}>
            <h2 className={TITLE}>{t.paceTitle}</h2>
            <div className="grid gap-0.5">
                <p className={NOTE}>{t.remaining}</p>
                {f.remaining === 0 ? (
                    <p className="text-400 leading-400 font-bold text-good">{t.reached}</p>
                ) : (
                    <p className="font-numeric text-500 leading-500 font-bold tracking-tight text-emphasis-foreground">{euro(f.remaining)}</p>
                )}
                <p className={`font-numeric ${NOTE}`}>{formatWhole(f.days_left, culture)} {t.daysLeft}</p>
            </div>
            <div className="grid gap-3">
                {bar(t.need, f.daily_need, "bg-plan", t.tipNeed)}
                {bar(t.pace, f.daily_pace, "bg-this-year", t.tipPace)}
            </div>
            {f.products_plan ? (
                <div className="mt-auto grid gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-200 leading-200">
                    <span className="text-foreground">{t.productsUnder(formatWhole(f.products_under, culture), formatWhole(f.products_plan, culture))}</span>
                    <span className="block h-1.5 rounded-full bg-card" aria-hidden="true">
                        <span className="block h-full rounded-full bg-bad/70" style={{ width: `${(Math.max(0, f.products_under ?? 0) / f.products_plan) * 100}%` }} />
                    </span>
                    {(f.products_under ?? 0) > 0 && (
                        <button type="button" onClick={onShowBelow} className="pointer-coarse:min-h-11 inline-flex items-center gap-1 self-start rounded-full py-0.5 font-semibold text-brand-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                            {t.showBelow}
                            <ArrowDown className="size-3.5" aria-hidden="true" />
                        </button>
                    )}
                </div>
            ) : null}
        </section>
    );
}

// ---------------------------------------------------------------------------------------------

/**
 * Plan: will the year reach its plan, and where it falls short (`queries/plan/overview.ts`, `queries/plan/gaps.ts`). The
 * whole year, with the filters on the products and the switch between Contoso's own sales and the sell-out. From 1400px
 * wide the year stands beside what it takes, in two shares of the width to one, the months across the width under them,
 * and Where the plan falls short across the width at the foot; below, one under the other. The button of What it takes sets Where the plan falls
 * short to the products below their plan and scrolls to it. A tap on a row of Where the plan falls short shows the months of that
 * row alone, named in a pill beside the title of the months, and brings the months into view; the pill, a second tap, a
 * new switch or new filters let it go.
 */
export function PlanPage() {
    const { t } = useWords();
    const { filters } = useContoso();
    const [set, setSet] = usePlanDataSet();
    const [kind, setKind] = useState<RowKind>("distributor");
    const [chip, setChip] = useState<Chip>("all");
    const [held, setHeld] = useState<{ row: RowScope | null; filters: typeof filters; set: typeof set }>({ row: null, filters, set });
    const chosen = held.filters === filters && held.set === set ? held.row : null;
    const setChosen = (row: RowScope | null) => setHeld({ row, filters, set });
    const gaps = useRef<HTMLElement>(null);
    const months = useRef<HTMLElement>(null);
    const result = useSemanticModelQuery({ connection, query: planOverview.figuresQuery(set, filters) });
    const f = rowsOf<Figures>(result.data)[0];
    const wait = waiting(result.data, "h-56");
    const choose = (row: RowScope | null) => {
        setChosen(row);
        if (row) months.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    const showBelow = () => {
        setChosen(null);
        setKind("item");
        setChip("below");
        gaps.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <DataSetSwitch value={set} onChange={setSet} />
            {f ? (
                <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <YearCard f={f} />
                    <PaceCard f={f} onShowBelow={showBelow} />
                </div>
            ) : (
                wait
            )}
            <section ref={months} className={`@container ${CARD} scroll-mt-20 lg:scroll-mt-40`} aria-label={t.monthsTitle}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 className={TITLE}>{t.monthsTitle}</h2>
                        <p className={NOTE}>{t.monthsNote}</p>
                    </div>
                    {chosen !== null && (
                        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-signal/10 py-1 pr-1 pl-3 text-200 leading-200 font-semibold text-signal">
                            <span className="truncate">{t.column[chosen.kind]}: {chosen.name ?? (chosen.kind === "distributor" ? t.otherCustomers : "–")}</span>
                            <button type="button" onClick={() => setChosen(null)} aria-label={t.collapse} title={t.collapse} className="pointer-coarse:size-11 grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-signal/15 focus-visible:ring-2 focus-visible:ring-ring">
                                <X className="size-3.5" aria-hidden="true" />
                            </button>
                        </span>
                    )}
                </div>
                <MonthsChart key={chosen ? `${chosen.kind}:${chosen.name}` : "all"} set={set} filters={filters} row={chosen} />
            </section>
            <GapsCard
                ref={gaps}
                set={set}
                filters={filters}
                kind={kind}
                setKind={(next) => {
                    setKind(next);
                    setChip("all");
                    setChosen(null);
                }}
                chip={chip}
                setChip={setChip}
                chosen={chosen}
                onChoose={choose}
            />
        </div>
    );
}
