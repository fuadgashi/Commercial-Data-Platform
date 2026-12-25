import { Boxes, Store, Target, UserPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatEuro, formatPercent, formatWhole, words } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Briefing } from "@/queries/home/briefing";

function changeClass(value: number | null) {
    if (value === null) return "text-muted-foreground";
    return value >= 0 ? "text-good" : "text-bad";
}

function Tile({ label, value, change, note }: { label: string; value: string; change?: number | null; note: string | null }) {
    const { culture } = useViewer();
    return (
        <article className="rounded-card border border-border bg-card p-5">
            <p className="text-200 leading-200 font-semibold text-muted-foreground">{label}</p>
            <p className="mt-2 font-numeric text-600 leading-600 font-bold tracking-tight text-emphasis-foreground">{value}</p>
            <p className="mt-2 text-200 leading-200">
                {change !== undefined && <span className={cn("font-semibold", changeClass(change))}>{formatChange(change, culture)} </span>}
                <span className="text-muted-foreground">{note}</span>
            </p>
        </article>
    );
}

/**
 * The four tiles under the hero: the plan to date, the projected year-end, the payments received and the customers
 * buying; and the lines of "Across the business", the stock with the products running low and the sell-out with the
 * sell-through.
 */
export function BriefingSections({ b }: { b: Briefing }) {
    const { culture } = useViewer();
    const w = words(culture);

    const lines: { icon: LucideIcon; label: string; value: string; detail: string }[] = [
        {
            icon: Target,
            label: w.plan,
            value: `${formatEuro(b.daily_need, culture, true)} ${w.neededPerDay}`,
            detail: `${w.pace} ${formatEuro(b.daily_pace, culture, true)} · ${formatWhole(b.days_left, culture)} ${w.workingDaysLeft}`,
        },
        {
            icon: Boxes,
            label: w.stock,
            value: `${formatWhole(b.cover_total, culture)} ${w.daysOfCover} · ${w.itemsLow(b.items_low ?? 0, formatWhole(b.items_low, culture))}`,
            detail: `${b.central_label ?? ""} ${formatWhole(b.cover_central, culture)} · ${w.distributors} ${formatWhole(b.cover_distributors, culture)}`,
        },
        {
            icon: UserPlus,
            label: w.newCustomers,
            value: `${formatWhole(b.customers_new, culture)} ${w.newThisYear}`,
            detail: `${formatWhole(b.customers, culture)} ${w.customers.toLowerCase()}`,
        },
        {
            icon: Store,
            label: w.sellOut,
            value: formatEuro(b.sell_out, culture),
            detail: `${formatPercent(b.sell_through, culture)} ${w.sellThroughNote}`,
        },
    ];

    return (
        <>
            <section className="grid grid-cols-1 gap-(--grid-gap) sm:grid-cols-2 xl:grid-cols-4" aria-label={w.briefing}>
                <Tile label={w.planToDate} value={formatEuro(b.plan_ytd, culture)} change={b.plan_index} note={b.against_plan_label} />
                <Tile label={w.projected} value={formatEuro(b.projected, culture)} change={b.projected_index} note={b.against_plan_label} />
                <Tile label={w.paymentsReceived} value={formatEuro(b.payments, culture)} change={b.payments_index} note={b.same_days_label} />
                <Tile label={w.customers} value={formatWhole(b.customers, culture)} change={b.customers_index} note={b.same_days_label} />
            </section>

            <section className="rounded-card border border-border bg-card p-6" aria-labelledby="across-title">
                <h2 id="across-title" className="text-500 leading-500 font-bold text-emphasis-foreground">{w.across}</h2>
                <ul className="mt-5 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
                    {lines.map((line) => (
                        <li key={line.label} className="flex items-start gap-3">
                            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-signal">
                                <line.icon className="icon-size-200" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-100 leading-100 font-bold uppercase tracking-[0.08em] text-muted-foreground">{line.label}</p>
                                <p className="mt-1.5 text-300 leading-300 font-semibold text-foreground">{line.value}</p>
                                <p className="mt-0.5 text-200 leading-200 text-muted-foreground">{line.detail}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </section>
        </>
    );
}
