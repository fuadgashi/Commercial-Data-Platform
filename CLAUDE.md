# Commercial Data Platform — notes for Claude

A Fabric lakehouse, a Power BI project (PBIP) and a Fabric app, published as an anonymised copy.
[README.md](README.md) maps every document in `docs/`. The rules live in those documents.

## Before a change

- Show the state now and the state after, and wait for a yes. A yes covers only what was shown — [docs/working-method.md](docs/working-method.md).
- Work on a branch. Never push to `main` and never merge a pull request.
- After a change in Fabric, read the item back and compare it with what was approved.

## Never

- Write a real company, person, place, product, account or id into any file: the invented names are in
  [docs/glossary.md](docs/glossary.md#invented-names).
- Write a figure from real data into any file, or a credential.
- Delete a row of a source or guess a value: give it a reason or an issue — [docs/distributor-files.md](docs/distributor-files.md#what-the-reader-never-does).
- Add a fact table without a rule in both roles — [docs/security.md](docs/security.md#the-roles).
- Put sell-in and sell-out in one visual without `ex VAT` — [docs/model.md](docs/model.md#two-bases).
- Decide in the app what a figure means — [docs/app.md](docs/app.md#calculations).
- Edit `catalogue.json` by hand: run `node scripts/chat-schema.mjs` in `apps/contoso-app`.

## Checks

Run the checks of the part that changed; the table is in [docs/maintenance.md](docs/maintenance.md). After a change to `README.md`, `docs/` or a comment that points at a
document, that is `python scripts/docs_check.py`.
