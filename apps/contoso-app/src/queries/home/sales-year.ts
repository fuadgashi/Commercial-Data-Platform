/**
 * The hero: sales of this year to date, the change against the prior year up to the same day,
 * and the model's labels for both, in the viewer's language.
 */
export const query = `EVALUATE
ROW(
    "total", [Sales Value Actual Year],
    "index", [Index Sales Value Actual/Prior YTD],
    "label", [Sales Value | MeasureLabel],
    "prior_label", [Prior Year To Date | MeasureLabel]
)`;

export interface SalesYear {
    total: number | null;
    index: number | null;
    label: string | null;
    prior_label: string | null;
}
