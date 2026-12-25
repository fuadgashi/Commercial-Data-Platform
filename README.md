# Commercial Data Platform

[![Checks](https://github.com/fuadgashi/Commercial-Data-Platform/actions/workflows/checks.yml/badge.svg)](https://github.com/fuadgashi/Commercial-Data-Platform/actions/workflows/checks.yml)

Analytics for a supplier that sells through distributors, from its ERP and the distributors' Excel files to the screen: a
Microsoft Fabric lakehouse, a Power BI semantic model with two reports, and a web app with an AI assistant on the same model.

The supplier knows what it invoiced to its distributors, and nothing after that. Which retailers buy, which have stopped,
whether a region is on plan, whether a good month was real demand or a full warehouse: the answers sit in files that every distributor
writes in its own way. The project turns those files and two ERPs into one set of figures that management and the sales team can trust.

**Built with** Microsoft Fabric (Lakehouse, Copy job, Python notebooks with pandas and PyArrow, pipelines) · Power BI (TMDL, DAX functions,
calculation groups, row- and object-level security, PBIP) · React and TypeScript · Claude on Microsoft Foundry · GitHub Actions

## Where to look

| To see | Open |
|---|---|
| how I work, in nine questions | [how-i-work.md](docs/how-i-work.md) |
| four problems, each from risk to proof | [examples.md](docs/examples.md) |
| the problem, what I built and the hard parts | [project.md](docs/project.md) |
| how I work with Claude Code: approvals, guards and proof | [working-method.md](docs/working-method.md) |
| why it is built this way, and what each choice costs | [decisions.md](docs/decisions.md) |
| data engineering code | [the reader of the files](fabric/notebook_silver_sharepoint.Notebook/notebook-content.py) and [the business rules](fabric/notebook_gold_distributor.Notebook/notebook-content.py) |
| the tests of the data rules | [gold rules](scripts/tests_gold/test_gold_rules.py) and [distributor files](scripts/tests_silver/test_files.py) |
| DAX and access rules | [the function library](reports/Commercial-Model.SemanticModel/definition/functions.tmdl) and [the role of the sales team](reports/Commercial-Model.SemanticModel/definition/roles/Sales.tmdl) |
| app and AI code | [the query builder of the assistant](apps/contoso-app/src/lib/chat/dax-builder.ts) and [its instructions](apps/contoso-app/rayfin/functions/src/chat/prompt.ts) |

## How it fits together

```mermaid
flowchart LR
    E1[(Business Central)] -->|Copy job| B[(Bronze)]
    E2[(Wholesale ERP)] -->|Copy job| B
    F[Distributors' files<br/>in SharePoint] -->|copy of every version| B
    B -->|silver notebooks| S[(Silver)]
    S -->|gold notebook| G[(Gold)]
    G -->|import| M[Semantic model]
    M --> R1[Report for management]
    M --> R2[Report for the sales team]
    M --> A[App with AI assistant]
```

## What is in the repository

| Folder | Holds |
|---|---|
| `fabric/` | the Fabric items: three Lakehouses, two Copy jobs, five Python notebooks, the daily pipeline and the Variable library |
| `reports/` | the semantic model in TMDL, the report for management and the report for the sales team |
| `apps/contoso-app/` | the Fabric app: React and TypeScript, built from Microsoft's `dataapp` template |
| `scripts/` | the release, the checks, the guards for Claude Code and the tests |
| `.claude/` | what Claude Code may do, has to ask for and may never do |
| `docs/` | the documents below |

**Names and data.** This is an anonymised copy of a real project. Every company, person, place, product, account and id is
invented or a placeholder. The lists and the plan weights in the business rules are example values; the general limits, such as 30, 60 and
90 days, are the ones used in the project. The structure, the method and the code are the work itself.

**No data and no figures.** The repository has no data and no screenshots, so the reports open without data until the parameters point
to a source.

**Opening the reports.** Open a `.pbip` file in `reports/` with Power BI Desktop. It reads the model from this repository, so it
needs no workspace.

## Documents

| Document | Covers |
|---|---|
| [project.md](docs/project.md) | the problem, what was built, the hard parts |
| [how-i-work.md](docs/how-i-work.md) | nine questions I ask of every data project, and how this one answers them |
| [examples.md](docs/examples.md) | four worked examples, each with the code and the test |
| [working-method.md](docs/working-method.md) | one change from request to result, the approvals and the guards |
| [decisions.md](docs/decisions.md) | the main design decisions, each with its reason and its cost |
| [platform.md](docs/platform.md) | the sources, the Lakehouse layers, the daily load and what stops it |
| [distributor-files.md](docs/distributor-files.md) | how the distributors' files are read, matched and priced |
| [model.md](docs/model.md) | the two data sets, the function library, the comparisons |
| [business-rules.md](docs/business-rules.md) | plan, promotions, discounts, receivables, stock, import market, groups |
| [report.md](docs/report.md) | the two reports, their notation and the phone layout |
| [app.md](docs/app.md) | the app, the assistant and its limits |
| [security.md](docs/security.md) | who sees what, and how it fails closed |
| [release.md](docs/release.md) | how a change reaches production, and how to go back |
| [maintenance.md](docs/maintenance.md) | the checks, where a rule goes, the setup |
| [glossary.md](docs/glossary.md) | the terms and the invented names |
| [sources.md](docs/sources.md) | the vendor pages behind the statements on how a product behaves |

## Checks

They run on every push to `main` and every pull request (`.github/workflows/checks.yml`): the data rules run on invented rows, the documents
and the pointers in the code are compared with the files, the model, the roles and the phone layout are checked, and the app is type-checked, linted and
tested. [maintenance.md](docs/maintenance.md) says what each one finds. None of them needs a connection to Fabric.

## Licence

© 2026 Fuad Gashi. All rights reserved. Published to show the work and the method; no licence to use, copy, modify or
distribute any part of it is granted. See [LICENSE](LICENSE). The app is built from Microsoft's template, which keeps its
own licence (`apps/contoso-app/LICENSE`).
