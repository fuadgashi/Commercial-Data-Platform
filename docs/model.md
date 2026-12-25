# The semantic model

[← README](../README.md)

`reports/Commercial-Model.SemanticModel` is a star schema in import mode, read by both reports and the app.

## The two sales facts

| Fact | One row is | Source |
|---|---|---|
| `sell_in` | an item line of Contoso's own invoice, or of a credit memo with a minus | Business Central |
| `sell_out` | a product row of a distributor's file, valued at Contoso's price to that distributor | the files |

Each page shows one of the two, chosen with a switch. Every base measure reads `Selected Data Set` once and answers from that fact, and a measure built on a base measure
follows without naming the switch.

A dimension that only one fact has, such as the retailer, reaches the other through a key column that is always blank. A filter on a retailer then leaves no row of
`sell_in`, and no measure has to test for it.

The other facts are the plan, the payments, credit notes, balances and movements of the customers, the stock and its lots, the distributors' counts and the customs imports. Their
rules are in [business-rules.md](business-rules.md).

## Two bases

Contoso's own sales are at list price *with* VAT, before discount, because Contoso invoices that way. The sell-out is at Contoso's price *without* VAT, because the
price lists of the distributors are. The two never share a visual. Measures with `ex VAT` in the name put both on one basis for the cases that need it.

Profit and margin use the posted net amounts and the cost, both without VAT, and exist only for Contoso's own sales.

## The function library

`functions.tmdl` holds the logic, and most measures are one call [[dax-udf]](sources.md#dax-udf). The main families:

| Family | Functions | Do |
|---|---|---|
| time | `YearToDay`, `PrevYear`, `PrevPeriod`, `YearToGo`, `TwelMonthFull` | set the window |
| comparison | `IndexDif`, `ValueVariance`, `IndexRatio` | change in percent and in value, blank for the future |
| typical period | `AvgDay`, `AvgWeek`, `AvgMonths`, `MaxMonth` | a normal or best period, per working day where the figure adds up |
| causes | `SellOutGrowthCauses`, `ProfitBridgeEffect`, `ImportBridgeEffect` | split a change into parts that add up to it exactly |
| receivables | `BalanceOn`, `DaysSalesOutstanding` | the balance on any day, the days of sales unpaid |
| display | `RagColor`, `IndexFormat`, `HtmlCompareCard` | colours, arrows, cards |

## Comparisons

| Ends with | Compares this year to date with |
|---|---|
| `Actual/Prior YTD` | last year up to the same day |
| `Actual/Prior` | last year for the whole selected period |
| `Actual/Plan` | the plan of the selected period |
| `Actual/Monthly Max` | the best of the last twelve whole months |

In a closed period the first two are equal. In an open one only the first is a fair comparison ([the example](examples.md#an-open-month-against-last-year)).

## Calculation groups

Five groups apply a window or a comparison to whichever measure a visual shows [[calculation-groups]](sources.md#calculation-groups). `year_plan_compare`, `year_compare` and
`week_compare` serve the matrices and week charts of the report. `time_window` and `period_compare` serve the app and its assistant: an item on a base measure gives the same figure as the
named measure with the same words.

## Small residues

Amounts are floating-point numbers, so an invoice and its credit memo can leave a fraction of a cent [[data-types]](sources.md#data-types). `NoResidue` returns blank when the
amount rounds to zero. Without it, a day with no sales shows a figure in scientific notation.

## Query groups

Every query sits in one of four groups: `Fact`, `Dimension`, `Parameters` for the server and the database, and `Infrastructure` for the switches, the bands, the labels, the table of
users and the hosts of the measures.

## Testing a change to a measure

1. Run every used measure before and after, for each data set, on the same refresh. A number may differ by floating-point noise, not more.
2. Open the pages that show the changed measures, in both reports.
3. Look at them as one user of each privilege ([security.md](security.md#testing-the-roles)).

The two result sets are compared in Power BI Desktop, not by a script in this copy.
