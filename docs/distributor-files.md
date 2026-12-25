# The distributors' files

[← README](../README.md)

`notebook_silver_sharepoint` reads every workbook of the distributors and the client. `notebook_gold_distributor` turns the sell-out rows into figures. This part has
the most rules, because nobody in the project decides what the files look like.

## A feed is a declaration

Each folder is a *feed*: the sheet to read, the fields, the headers that can name each field, and the fields a file must hold. A new spelling of a header is one more
alias in the list, not new code.

The shapes differ more than the names: a list with one row per sale, a grid with products down and cities across, a stock count with its date in the sheet or in the file name.

## What the reader never does

- **It never takes a total.** A total row is kept with the reason it was left out. Sums are made in the model.
- **It never deletes a row.** A blank, title or total row stays in silver with an `excluded_reason`.
- **It never guesses a value.** A date or a number in a form it does not know becomes an issue on the row.
- **It never overwrites the original.** The table `cell` holds every cell that was read as text, with its file, sheet, row and column. The file with the users is the one exception,
  because it holds personal data.

An issue is *blocking* when a required field has no usable value; the row stays in silver and does not reach gold. When a source will not correct a value, the client decides
it, and the notebook's `CORRECTIONS` records the reason, the decider and the date through a pull request.

## Which file counts

- **The days in the file decide, not its name.** People type the names by hand.
- **Each day counts from one file.** The file of the whole month comes first, then the running files. The rows of the other files stay, marked as covered.
- **One wrong date takes nothing away.** A stray day far from the others gives way to every other file.
- **A file that cannot be read replaces nothing.** Its last good rows stay, marked `carried_over`, or the other files of the month count, and the run ends with an error.
- **A month that shrinks stops the run** ([the example](examples.md#a-broken-replacement-file)).

## Matching a product

Each distributor has its own codes. Gold looks for Contoso's item in this order and stops at the first match:

1. the distributor's code in Contoso's list;
2. the item's own number, when the distributor uses it;
3. codes outside the list, where one code can stand for several items and a word in the name decides;
4. the exact product name, for rows with no usable code.

Before the last step, a row without a code can borrow one, when the same name carries exactly one code elsewhere in that distributor's rows. A name with two codes lends none.
**What matches nothing stays**, with a blank item, so the total holds and the gap can be seen.

## Finding the retailer

The key is the retailer's tax number. The client's corrections of wrong numbers come first. A row without a number takes the one that the same client of that distributor
carries most often. For the distributor that sends no numbers, a workbook of the client gives the number by buyer name and town. A name listed with two numbers gets
none.

Some rows never name their retailer. They count by distributor, place and product.

## Valuing a row

The files hold packs. The value is Contoso's own price to that distributor, from the latest invoice for that item, without VAT.

- Several invoices on one day give one price, weighted by quantity.
- **An invoice that a correction cancelled gives no price.** The credit memo names the invoice, and its quantity is taken off at the same unit price. A return cancels
  nothing: the goods were sold at that price.
- A distributor that buys from another distributor takes that one's prices.

Some rows are no sale to a retailer, such as a distributor's own credit notes or a delivery to another distributor's depot. Rules in `MAPPINGS` leave them out.

## The list of errors

`quality.data_error` has one entry for each thing that a person has to correct, not one for each row: an unknown product, a retailer without a number, a whole month booked on
one day, a code that does not fit the name. Each type says who corrects it, the client or the distributor.

An entry opens with the first load that finds the error, and closes with the first load that no longer does. If the error returns, a new entry opens. Nobody ticks anything
off by hand.
