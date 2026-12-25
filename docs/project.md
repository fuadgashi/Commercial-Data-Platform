# The project

[← README](../README.md)

## The problem

Contoso makes products and sells them to a few distributors. The distributors sell on to retailers. Contoso's ERP knows what it invoiced to the
distributors, and nothing after that.

What happens after that decides most questions: which retailers buy, which products they stop buying, whether a region is on plan, and whether a good month was real demand or
a distributor filling its warehouse.

The answers were in files. Each distributor sends Excel files in its own layout. One names the retailer by its tax number, another by a spelling, a third not at all.
Product codes are the distributor's own. The plan, the promotions and the customs records are workbooks too.

## What the client needed

- One place for what Contoso sells (sell-in) and what the distributors sell on (sell-out), with the same products and calendar.
- Figures that explain themselves: against last year and against the plan to date.
- A view for the sales team that shows the sell-out and nothing from the company's own books.
- Receivables, discounts, stock and the import market beside the sales, not in separate files.
- A load that runs several times a day without anyone watching it.

## What I built

| Part | In short |
|---|---|
| **Lakehouse** | bronze, silver and gold; Copy jobs for the two ERPs, Python notebooks for the rest ([platform.md](platform.md)) |
| **File reader** | reads every workbook by declared rules, keeps every original cell and lists every problem ([distributor-files.md](distributor-files.md)) |
| **Semantic model** | two sales facts behind one switch, and a library of DAX functions ([model.md](model.md)) |
| **Two reports** | one for management, one for the sales team, on desktop and phone ([report.md](report.md)) |
| **App** | the main questions in a web app, with an assistant that answers from the model's measures ([app.md](app.md)) |
| **Release and checks** | a release that looks at the last load first, and tests of the data rules on every pull request ([release.md](release.md)) |

## The hard parts

**Files that nobody controls.** A layout changes without notice, a total row looks like data, a month arrives twice. See
[distributor-files.md](distributor-files.md#what-the-reader-never-does).

**The same product under many codes.** A product is matched in fixed steps. What matches nothing stays visible without an item, so the total is still right. See
[distributor-files.md](distributor-files.md#matching-a-product).

**What a sell-out row is worth.** The files give packs, not Contoso's value. Each row is priced from Contoso's own invoices, without the ones that a correction
cancelled. See [distributor-files.md](distributor-files.md#valuing-a-row).

**Two kinds of sales in one report.** One includes VAT and has customers, the other excludes it and has retailers. They are never added up. See [model.md](model.md#two-bases).

**Credit that depends on the person.** A sales agent is credited with every product sold in a region, a field representative only with the products in their plan. A key in the
data solves it, so no measure needs a branch. See [business-rules.md](business-rules.md#plan).

**Hiding the books from the sales team.** The role removes Contoso's own sales, payments and stock, while the same pages keep working. See [security.md](security.md#the-roles).
