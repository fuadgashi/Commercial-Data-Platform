# Business rules

[← README](../README.md)

The rules behind the figures, by subject. The lists and the plan weights in the code are example values; the general limits, such as 30, 60 and 90 days, are the ones used in the project.

## Plan

The plan is a sell-out plan: item, place, distributor and month, from the client's workbook. Gold spreads each month over its working days with a weight for the weekday and one for the position in the
month, because sales rise towards the month's end. A straight split would call every month late until its last week.

**Who is credited.** A sales agent is credited with every product sold in the places of their region. A field representative is credited only with
the products of their plan, in their places. Gold writes that rule into the key `fieldrep_place_id`, which is blank on every other line. The table `fieldrep_place` filters it, so every measure
is right for both without a branch. The two totals overlap and are never added up.

**Contoso's own sales** are set against the same plan, with the VAT of each product added. The sales of a customer that is no distributor count as their own plan, so the total stays complete.

## Promotions

A promotion is an item, a period and steps: from this quantity, this discount. The calculated discount groups the sell-out by retailer, item and day, finds the highest step reached, and
takes the highest discount where promotions overlap.

The paid discount comes from the credit notes for commercial activities, in the month they pay for, not the month they were posted. A credit note names no product and no retailer, so the two meet only
by distributor and month. Paid above calculated shows as bad.

## Discounts

The total discount has two parts: the discount on the invoice (list value less posted amount) and the commercial credit notes. Credits for expired goods are no discount and stay out. Both parts are without
VAT, and so is the base of the discount share. A rise shows as bad.

The ERP has no kind for a credit note. Gold reads it from the words of the description and puts what matches nothing in a kind of its own.

## Receivables

- **The balance** of any day is the last month end plus the movements since, and gold proves on every load that this holds.
- **The age** counts from the invoice date, because the invoices carry no payment terms. Payments that the ERP left unapplied settle the oldest open invoices first.
- **Days sales outstanding** is the balance divided by the net credit sales, times the days of the period, both with VAT from the same ledger. A single month jumps when a distributor buys in lumps; a quarter is
  steadier.
- **Not moving** marks a customer with debt over 90 days and no payment for 90 days.

## Stock

The stock of Contoso's stores is today's, whatever the date filter. A distributor's stock is its latest count, brought to today: plus what Contoso sold it since, less what it sold on.

The cover is the stock divided by the sell-out per day of the last 90 days. Under 30 days a product runs short; over 365 it is overstocked.

**The forecast** of the rest of the year is last year's sell-out of the same days, times this year's growth so far, at most three times last year. It is made for each product and distributor and
then summed, so each pair keeps its own season. A pair without history takes this year's sales per working day. The forecast is set against the stock, and a product is short when a whole pack
is missing.

Lots are grouped by expiry: expired, two groups that expire next, later, and no date. An expired lot counts as stock until the ERP writes it off.

## Import market

The customs records give the packs and the value that every importer brought into the country, by year and without a date. Each market measure therefore reads one customs year, the latest or the one before.

Contoso's items meet the market through a *market family*, one name for each kind of product, kept as a list in gold. Contoso's share is its sell-out over its sell-out plus the imports of the family, in packs. Packs of
different sizes count alike, so the share is approximate.

The change in the import value is split into packs, price, new products and dropped products, which add up to it exactly.

## Groups and matrix

**Groups.** k-means sorts the products and the retailers into four groups each, on the last twelve whole months [[k-means]](sources.md#k-means). Products are placed by value sold and retailers
reached, retailers by value bought and number of products. The value is taken as a logarithm and both measures as standard scores, so a few large ones do not set the scale. The starting points are fixed, not
random: the same data gives the same groups. It runs in DAX at the refresh.

**Matrix.** The growth-share matrix of BCG [[growth-share]](sources.md#growth-share) places each product by its growth and by its size against the average product of the same market family, not
against competitors, because the model has no sales of theirs. Products below a minimum of sales stay out.
