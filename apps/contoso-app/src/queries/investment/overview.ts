import { daxFilters, daxText, type Filters } from "../contoso/filters";
import { daxPeriod, type Period } from "../contoso/period";

/**
 * Investment → Overview: what Contoso spends to sell and who receives it, as the report's `Investment` page counts it
 * (docs/business-rules.md, Discounts). The discount on the invoices and the commercial credit notes read Contoso's own sales
 * (`data_set_order` 1), the period as the date filter and the filters of the page. Every amount, every share and every
 * change is a measure or a function of the model. The promotions are in `promotions.ts`.
 */
const OWN_SALES = "TREATAS({ 1 }, data_set[data_set_order])";

/** A measure as three columns: the period, the same days last year and the change. */
const compared = (name: string, measure: string, indent = "        ") => `${indent}"${name}", ${measure},
${indent}"${name}_prior", PrevYear(${measure}),
${indent}"${name}_index", IndexDif(${measure}, PrevYear(${measure}))`;

/**
 * The four figures: the investment in total, its two parts, on the invoices and by credit note, and its share of the
 * sales at list price, each against the same days last year; with the sales at list price the share reads.
 */
export function kpisQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
CALCULATETABLE(
    ROW(
${compared("total", "[Total Discount]")},
${compared("invoice", "[Invoice Discount]")},
${compared("credit", "[Credit Notes]")},
${compared("share", "[Discount Share]")},
${compared("invoice_share", "[Invoice Discount Share]")},
${compared("list", "[Sales Value ex VAT]")}
    ),
    _period,
    ${OWN_SALES}${daxFilters(filters)}
)`;
}

type Compared<K extends string> = Record<K | `${K}_prior` | `${K}_index`, number | null>;
export type InvestmentKpis = Compared<"total" | "invoice" | "credit" | "share" | "invoice_share" | "list">;

/** A measure in the same month last year: this month stops at the same day as today, every other month runs to its end. */
const sameDaysPrior = (measure: string) => `CALCULATE(PrevYear(${measure}), FILTER(VALUES('date'[date]), 'date'[date] <= TODAY() || 'date'[date] > _month_end))`;

/**
 * The 12 months of this year, whatever the period: the investment in its two parts and its share of the sales, each
 * month against the same month last year; this month runs to today, against the same days last year.
 */
export function monthsQuery(filters: Filters): string {
    return `DEFINE
    VAR _this_year = FILTER(ALL('date'[date]), YEAR('date'[date]) = YEAR(TODAY()))
    VAR _month_end = EOMONTH(TODAY(), 0)
EVALUATE
SUMMARIZECOLUMNS(
    'date'[year_month_key],
    _this_year,
    ${OWN_SALES}${daxFilters(filters)},
    "invoice", [Invoice Discount],
    "credit", [Credit Notes],
    "total", [Total Discount],
    "total_prior", ${sameDaysPrior("[Total Discount]")},
    "total_index", IndexDif([Total Discount], ${sameDaysPrior("[Total Discount]")}),
    "share", [Discount Share],
    "share_prior", ${sameDaysPrior("[Discount Share]")},
    "share_index", IndexDif([Discount Share], ${sameDaysPrior("[Discount Share]")})
)
ORDER BY 'date'[year_month_key]`;
}

export interface InvestmentMonth {
    year_month_key: number;
    invoice: number | null;
    credit: number | null;
    total: number | null;
    total_prior: number | null;
    total_index: number | null;
    share: number | null;
    share_prior: number | null;
    share_index: number | null;
}

/**
 * One row per partner with an investment or sales at list price in the period or in the same days last year: the sales
 * at list price, the investment in its two parts and in total, and its share of the sales, the total and the share each
 * against the same days last year. The largest investment first.
 */
export function partnersQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
SELECTCOLUMNS(
    FILTER(
        SUMMARIZECOLUMNS(
            customer[name],
            _period,
            ${OWN_SALES}${daxFilters(filters, undefined, "            ")},
            "@list", [Sales Value ex VAT],
            "@invoice", [Invoice Discount],
            "@credit", [Credit Notes],
${compared("@total", "[Total Discount]", "            ")},
${compared("@share", "[Discount Share]", "            ")}
        ),
        NOT ISBLANK([@total]) || NOT ISBLANK([@total_prior])
    ),
    "name", customer[name],
    "list", [@list],
    "invoice", [@invoice],
    "credit", [@credit],
    "total", [@total],
    "total_prior", [@total_prior],
    "total_index", [@total_index],
    "share", [@share],
    "share_prior", [@share_prior],
    "share_index", [@share_index]
)
ORDER BY [total] DESC`;
}

export interface InvestmentPartner {
    name: string | null;
    list: number | null;
    invoice: number | null;
    credit: number | null;
    total: number | null;
    total_prior: number | null;
    total_index: number | null;
    share: number | null;
    share_prior: number | null;
    share_index: number | null;
}

/** The credit notes of the period by kind, each against the same days last year, the largest first. A credit note carries no product, so the filters on the items do not apply. */
export function kindsQuery(period: Period, filters: Filters): string {
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
FILTER(
    SUMMARIZECOLUMNS(
        credit_kind[credit_kind],
        _period,
        ${OWN_SALES}${daxFilters(filters, ["partner"], "        ")},
${compared("amount", "[Credit Notes]")}
    ),
    NOT ISBLANK([amount]) || NOT ISBLANK([amount_prior])
)
ORDER BY [amount] DESC, credit_kind[credit_kind]`;
}

export interface CreditKind {
    credit_kind: string | null;
    amount: number | null;
    amount_prior: number | null;
    amount_index: number | null;
}

/** The most lines a side panel lists; the panel says when there are more. */
export const LINES_LIMIT = 200;

/**
 * The commercial credit-note lines of the period, of one kind or of every kind (`kind` null): the day, the document,
 * the partner, the kind, the words of the line and the amount, the largest first, at most `LINES_LIMIT` and one more,
 * so the panel knows there are more. The lines are the ones `Credit Notes` counts.
 */
export function linesQuery(period: Period, filters: Filters, kind: string | null): string {
    const ofKind = kind === null ? "" : `,\n        TREATAS({ ${daxText(kind)} }, credit_kind[credit_kind])`;
    return `DEFINE
    VAR _period = ${daxPeriod(period)}
EVALUATE
TOPN(
    ${LINES_LIMIT + 1},
    SUMMARIZECOLUMNS(
        'date'[date],
        credit_note[document_no],
        customer[name],
        credit_kind[credit_kind],
        credit_note[description],
        _period,
        ${OWN_SALES}${daxFilters(filters, ["partner"], "        ")}${ofKind},
        "amount", [Credit Notes]
    ),
    [amount], DESC
)
ORDER BY [amount] DESC, 'date'[date] DESC, credit_note[document_no]`;
}

export interface CreditLine {
    date: unknown;
    document_no: string | null;
    name: string | null;
    credit_kind: string | null;
    description: string | null;
    amount: number | null;
}
