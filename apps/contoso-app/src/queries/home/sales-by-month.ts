/**
 * The scrub line: for each month, sales this year to date, the prior year (the whole month, the
 * ghost line), the prior year up to the same day and the change against it.
 */
export const query = `EVALUATE
SUMMARIZECOLUMNS(
    'date'[month],
    'date'[month_name],
    "actual", [Sales Value Actual Year],
    "prior", [Sales Value Prior Year],
    "prior_ytd", [Sales Value Prior Year YTD],
    "index", [Index Sales Value Actual/Prior YTD]
)
ORDER BY 'date'[month]`;

export interface SalesMonth {
    month: number;
    month_name: string;
    actual: number | null;
    prior: number | null;
    prior_ytd: number | null;
    index: number | null;
}
