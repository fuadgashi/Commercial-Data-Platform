# Decisions

[← README](../README.md)

The choices a future maintainer would otherwise argue again, each with its reason and its cost.

## The platform

**Load everything on every run.** The sources are small and give no reliable marker of a change, so a full overwrite is the simplest load that is always right. *Cost:* the
work grows with the data.

**Plain Python, no Spark.** One node with pandas and delta-rs finishes the load on a small capacity. *Cost:* a much larger source would need a rewrite of the notebook that
reads it.

**Bronze copies the files, although a shortcut exists.** A shortcut shows only the present file, and people replace files. *Cost:* storage, and one more notebook.

**Business rules in gold, not in silver.** A rule about the data has one place, and the report, the app and the assistant agree. *Cost:* a small change needs a load,
not only a refresh.

**Lists in the notebook, not in a table somebody edits.** A mapping changes through a pull request, so every change is reviewed and dated. *Cost:* the client cannot change one
without a builder. The workbooks of tax numbers are the exception, and the client fills them.

**A failed file is loud but not fatal.** Gold is built with the last good rows, and the run still ends as failed. *Cost:* a reader can see older rows for one distributor.

## The model

**One switch between sell-in and sell-out, not two sets of measures.** A page works for both. *Cost:* the two may not be compared in one visual, because their basis differs
([model.md](model.md#two-bases)).

**Always-blank keys, not tests in the measures.** A measure that tests a filter names the customer table, and it breaks in the role that hides that table. *Cost:* a few hidden columns that look
pointless without this note.

**A second table of places for the field representatives.** It keeps their credit rule in the data. *Cost:* agent and representative cannot be in one table
visual.

**Two comparisons with last year.** One cuts both years at the same day, the other shows the whole selected period, which a line towards the month's end needs. *Cost:* the reader has to know
which one a visual shows ([model.md](model.md#comparisons)).

**Logic in functions, measures as calls.** A fix to a window reaches every measure. *Cost:* a reader has to know the function library first.

**k-means in DAX.** The groups need no other tool and are as fresh as the model. *Cost:* two calculated tables that are harder to read than a script.

## Security

**Row and object rules in one role.** The two cannot come from different roles [[ols]](sources.md#ols), so each role holds everything it needs. *Cost:* a rule that both roles share is written twice.

**A separate report for the sales team.** The role already hides the data; a second report also removes the visuals that would be empty. *Cost:* a change to a shared page is made
twice.

**Users in a table, not in the roles.** A new user or scope is a row, not a change to the model. *Cost:* it works only after the next load and refresh.

## The app

**An app beside the reports.** The report answers fixed questions; the app opens a panel on any product or customer, and works better on a phone. *Cost:* a second front end to maintain.

**The language model picks, code writes the query.** A free-form DAX generator answers more questions and can be wrong in ways nobody sees. *Cost:* the assistant declines a question that no
measure answers.

**The assistant's queries run in the browser as the signed-in user.** The roles apply without extra code, and the server function never reads data. *Cost:* the conversation travels with every
call, so its length is limited.

## The release

**Two ways to production.** Lakehouse items go through a deployment pipeline by hand; the model and the reports through a workflow. *Cost:* two procedures to know
([release.md](release.md)).
