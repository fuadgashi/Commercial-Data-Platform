# The data platform

[← README](../README.md)

The data is loaded and prepared in Microsoft Fabric. The items are in `fabric/`, in the format that Fabric's Git integration writes.

## The layers

| Layer | Holds | Rule |
|---|---|---|
| **Bronze** | the ERP tables as the source delivers them, and every version of every file | no change to the data |
| **Silver** | typed tables with clean column names, and the parsed files | keeps every row; no business rule |
| **Gold** | the facts and dimensions of the model | every business rule about the data |

Bronze to gold follows the medallion architecture [[medallion]](sources.md#medallion).

## The sources

| Source | Gives | Loaded by |
|---|---|---|
| Business Central, Contoso's ERP | invoices, credit memos, the customer ledger, items, stock movements, costs | `copy_bronze_business_central` |
| The wholesale ERP of Northwind Logistics, a related distribution company | wholesale invoices, retailers, places | `copy_bronze_wholesale_erp` |
| A document library in SharePoint | the distributors' files, the plan, the promotions, the customs records | `notebook_bronze_sharepoint`, through a shortcut |

**Why the files are copied.** People replace files in SharePoint, and a shortcut shows only the present one. Bronze therefore keeps each version under its own path, with the time and a hash of
the bytes, and `file_version` says which one counts. A figure in a report can be traced to the exact file, also after somebody replaced it.

## The daily load

`pipeline_daily_load` runs several times a day.

```mermaid
flowchart LR
    CB[copy_bronze_business_central] --> SB[notebook_silver_business_central]
    CW[copy_bronze_wholesale_erp] --> SW[notebook_silver_wholesale_erp]
    BF[notebook_bronze_sharepoint] -.->|completed| SF[notebook_silver_sharepoint]
    SB -->|succeeded| G[notebook_gold_distributor]
    SW -->|succeeded| G
    SF -.->|completed| G
    G --> R[Refresh of the model]
    G --> F[Fail the run when a file failed]
```

- **Every run rebuilds and overwrites.** There is no watermark to repair after a failure. The files are the one shortcut: an unchanged file is not opened again, and its rows are
  taken over from silver. A change to the reader makes the next run read every file again.
- **A bad file does not stop the ERP data.** Gold waits for the ERP notebooks to *succeed*, but for the file notebooks only to *complete*. The run then ends as failed, after
  gold, so somebody looks at it.
- **The refresh starts from the last notebook**, not from a schedule, so the model never refreshes in the middle of a load. The notebook first brings the SQL endpoints up to date
  [[sql-endpoint-refresh]](sources.md#sql-endpoint-refresh), then refreshes, waits for the end and fails when the refresh fails.

The notebooks are plain Python with pandas, PyArrow and delta-rs, without a Spark cluster. The data is small enough for one node.

## What stops a load

A notebook checks everything before it writes the first table. If a check fails, the reports keep the last good data.

| Where | The load stops when |
|---|---|
| ERP to silver | a source table came empty |
| Files to silver | a month that silver holds loses more than a tenth of its rows or its quantity |
| Gold: balances | a customer's month-end balance is not the one before plus the movements in between |
| Gold: stock | the lots of an item and store do not add up to its stock of today |
| Gold: plan | the working days of a plan row do not add up to the month |
| Gold: size | a table is empty, or it or one of its months is much smaller than now |

A real drop is possible. A builder confirms it with a parameter that holds for one run.

A key without a dimension row does not stop the load. It is counted and printed, and never gets an invented row, because the total is right and the gap should be seen.

`load_log` gets a row when gold starts to write and one when it has finished. A run that breaks in between leaves the second one out, and
[the release](release.md) can see it.

## Gold

`notebook_gold_distributor` holds the business rules as functions that take DataFrames and return DataFrames. The same functions run outside Fabric on invented rows, which is how
`scripts/tests_gold/` tests them.

One cell, `MAPPINGS`, has every list and limit that the client decides: product codes, regions, kinds of credit note, the weights of the plan. A change to it is a pull
request.

## Two workspaces

Development and production hold the same items. A notebook takes the ids of its workspace from a Variable library, so no item changes on the way
([release.md](release.md)). No credential is in an item: the Fabric connections hold them.

## The SQL endpoint

The guard for SQL ([working-method.md](working-method.md#the-guards)) lets a query run only on an endpoint that this section names. This copy has a placeholder,
`YOUR-SQL-ANALYTICS-ENDPOINT`, so every query is blocked until a real one is written here.
