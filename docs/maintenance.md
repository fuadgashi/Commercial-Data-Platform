# Working on it

[← README](../README.md)

| Check | Run | Finds |
|---|---|---|
| Documents | `python scripts/docs_check.py` | broken links, a pointer in the code to a section that is gone, a source nobody cites |
| Fabric items | `python scripts/fabric_check.py` | a notebook that does not compile, a pipeline with a missing item or a loop, an unknown variable |
| DAX names | `python scripts/dax_names.py` | a table in a DAX expression that the model lacks |
| Colours | `python scripts/rag_colors.py --check` | an index whose colour measure is missing or different |
| Phone layout | `python scripts/mobile_check.py --strict` | text or a visual that does not fit |
| Gold rules | `python -m unittest discover -b -s scripts/tests_gold` | a business rule that gives another answer on the invented rows |
| Distributor files | `python -m unittest discover -b -s scripts/tests_silver` | a file that counts twice, replaces good rows or goes missing without an error |
| Model, release, guards | `python -m unittest discover -b -s scripts/tests` | a fact without a rule in a role, a slicer with a fixed date, an error in the release or a guard |
| App | `npx tsc -b`, `npx eslint .` and `npx vitest run` in `apps/contoso-app` | type errors, unused code, a changed query, a calculation in a query of the assistant |
| Catalogue | `node scripts/chat-schema.mjs --check` in `apps/contoso-app` | a catalogue that no longer fits the model |

None of them needs a connection to Fabric. The two suites of the data rules need the packages in their `requirements.txt`, at the versions that a Fabric Python notebook has.

## Where a rule goes

| Rule about | Place | Documented in |
|---|---|---|
| how a file is read | silver notebook | [distributor-files.md](distributor-files.md) |
| the data, true for every reader | gold notebook | [platform.md](platform.md), [business-rules.md](business-rules.md) |
| a figure | the model | [model.md](model.md), [business-rules.md](business-rules.md) |
| who sees what | the roles of the model | [security.md](security.md) |
| a page | the report or the app | [report.md](report.md), [app.md](app.md) |

## Habits

- Write the rule in the document and point at it from the code: `docs/model.md, Two bases`. `docs_check.py` follows the pointer.
- When a rule changes, write the test that fails first.
- Give each measure a description that says what it counts and on which basis. The assistant depends on it.
- Edit the PBIP files with Power BI Desktop closed.

## Setting it up

The guards need Claude Code 2.1.295 or later and a `python` command [[claude-hooks]](sources.md#claude-hooks).

This copy holds placeholders that start with `YOUR-`. Replace them in the Variable library, the shortcut of the bronze Lakehouse, `expressions.tmdl`, the `definition-liveConnect.pbir` of both reports, `rayfin/rayfin.yml` and the
function of the assistant. The item ids inside `fabric/` are invented; Fabric writes its own when the items are created.
