/** The weeks of this year as the rows of the weekly chart (`sales-week-chart.tsx`), in value or in packs. */
import { toModelDate } from "@/lib/format";
import type { contosoSalesWeeks } from "@/queries";

/** The sales in value or in packs. */
export type Measure = "value" | "packs";

/** The day of a date the model returns, at midnight in the viewer's time zone. */
function dayOf(value: unknown): Date | null {
    const moment = toModelDate(value);
    if (!moment || Number.isNaN(moment.getTime())) return null;
    return new Date(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate());
}

/** A week of the chart: the week in progress to date, the weeks after it without sales. */
export type WeekRow = ReturnType<typeof rowOf>;

export function weekRowsOf(weeks: contosoSalesWeeks.SalesWeek[], measure: Measure): WeekRow[] {
    // In quantity the packs take the places of the values
    return valueRowsOf(measure === "value" ? weeks : weeks.map((r) => ({
        ...r, sales: r.packs, prior: r.packs_prior, prior_days: r.packs_prior_days, sales_index: r.packs_index,
        plan: r.packs_plan, plan_days: r.packs_plan_days, plan_index: r.packs_plan_index,
    })));
}

/** The rows of weeks that hold their figures in value only. */
export function valueRowsOf(weeks: contosoSalesWeeks.ValueWeek[]): WeekRow[] {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return weeks.map((r) => rowOf(r, today));
}

function rowOf(r: contosoSalesWeeks.ValueWeek, today: Date) {
    const from = dayOf(r.from);
    const to = dayOf(r.to);
    const future = !!from && from > today;
    const current = !!from && !!to && from <= today && today <= to;
    return {
        month: r.month, month_name: r.month_name, week_month: r.week_month, from, to, current,
        sales: future ? null : r.sales,
        prior: current ? r.prior_days : r.prior,
        plan: current ? r.plan_days : r.plan,
        sales_index: future ? null : r.sales_index,
        plan_index: future ? null : r.plan_index,
    };
}
