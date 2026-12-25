/**
 * The tiles and the lines of "Across the business": the plan to date and the projected year-end
 * against the plan, the customers buying against the same days last year, the sell-through, the
 * daily need and pace of the plan, the days of stock cover with the products the model marks as running
 * low, the new customers, the sell-out, and the payments received this year against the same days last year.
 */
export const query = `EVALUATE
ROW(
    "plan_ytd", [Sales Plan YTD],
    "plan_index", [Index Sales Value Actual/Plan YTD],
    "projected", [Sales Value Projected Year-End],
    "projected_index", [Index Sales Value Projected/Plan],
    "customers", [Numeric Distribution Actual Year],
    "customers_index", [Index Numeric Distribution Actual/Prior YTD],
    "customers_new", [Numeric Distribution New Actual Year],
    "sell_through", [Sell-through Actual Year],
    "daily_need", [Plan Daily Need],
    "daily_pace", [Plan Daily Pace],
    "days_left", [Plan Working Days Remaining],
    "cover_total", [Stock Cover Days Total],
    "cover_central", [Stock Cover Days Central Store],
    "cover_distributors", [Distributor Stock Cover Days],
    "items_low", CALCULATE(COUNTROWS(FILTER(VALUES('item'[item_no]), [Stock Status] = "low")), TREATAS({ 2 }, data_set[data_set_order])) + 0,
    "payments", [Received Payments Actual Year],
    "payments_index", [Index Received Payments Actual/Prior YTD],
    "sell_out", [Sell-out Value Actual Year],
    "against_plan_label", [Against the Plan | MeasureLabel],
    "same_days_label", [Last Year Same Days | MeasureLabel],
    "central_label", [Central Store | MeasureLabel]
)`;

export interface Briefing {
    plan_ytd: number | null;
    plan_index: number | null;
    projected: number | null;
    projected_index: number | null;
    customers: number | null;
    customers_index: number | null;
    customers_new: number | null;
    sell_through: number | null;
    daily_need: number | null;
    daily_pace: number | null;
    days_left: number | null;
    cover_total: number | null;
    cover_central: number | null;
    cover_distributors: number | null;
    items_low: number | null;
    payments: number | null;
    payments_index: number | null;
    sell_out: number | null;
    against_plan_label: string | null;
    same_days_label: string | null;
    central_label: string | null;
}
