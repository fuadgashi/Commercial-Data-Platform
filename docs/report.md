# The reports

[← README](../README.md)

Both reports are thin: they hold pages and visuals, and read the shared model. In the repository, `definition.pbir` points at the
folder of the model, so Power BI Desktop opens a report without the service. `definition-liveConnect.pbir` holds the live connection
to the published model, and the release publishes the report with it.

| Report | For | Pages |
|---|---|---|
| `Commercial-Analytics` | management | sales by month, product and partner; payments and profit; the distributors' sell-out; stock, orders and expiry; prices and promotions; plan; import market; groups and matrix |
| `Distribution-Analytics` | the sales team | the sell-out: overview, distributors, regions, retailers and reach |

## From a figure to an action

- A card shows the figure, last year and the change, and a bar where a whole has parts.
- A list is ordered by what needs action: the retailers that stopped buying, the products that run short, the lots that expire first, the customers whose debt does not move.
- A right-click on a product or retailer opens its own page.
- The page of the distributors says how complete each file is, so nobody reads a missing file as a bad month.

## Notation

- An arrow and a sign show the direction, and the colour shows good or bad: more returns is ▲ and red. The meaning never hangs on the colour alone.
- An index asks for its colour with one annotation in the model, `RagColor = UpIsGood` or `UpIsBad`. `scripts/rag_colors.py` writes the measure, and a check fails when the two differ.
- Titles and help texts are rows of a table, read by one function.

## Phone layout

Each page has its own phone layout. A property that the phone layout leaves out takes the desktop value [[mobile-format]](sources.md#mobile-format), so a missing one brings a wide-screen
decision onto a small canvas. `scripts/mobile_check.py` works out the space that every visual needs and compares it with the space it has. It reads the files and draws nothing: the last look is
on a phone.
