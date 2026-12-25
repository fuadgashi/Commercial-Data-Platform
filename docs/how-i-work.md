# How I work

[← README](../README.md)

Nine questions I ask of every data project, and how this one answers them. Each answer links to the place in the repository that
shows it.

## Data engineering

**If a load breaks halfway or runs twice, are the figures still right?**

Every run rebuilds every table and overwrites it, so a second run repairs the first. Bronze keeps a copy of every version of every file, so any figure leads back to the
exact file it came from. A bad file does not stop the ERP data: its last good rows stay, gold is built, and only then does the run end as failed, so
somebody looks at it.

See [the daily load](platform.md#the-daily-load) and `fabric/`.

## Data quality and reconciliation

**Is an error caught before a reader finds it?**

The reader of the files never guesses: a value it cannot read becomes an issue on the row. Before gold is written, the figures have to prove
themselves: each month-end balance equals the one before plus the movements, the lots add up to the stock, the days of the plan add up to the month. A month
that suddenly shrinks stops the load. Every error that a person has to correct is an entry in a list, open until a load no longer finds it.

See [what stops a load](platform.md#what-stops-a-load), [the list of errors](distributor-files.md#the-list-of-errors) and
[a broken replacement file](examples.md#a-broken-replacement-file).

## Business logic

**Does a word mean the same thing on every screen?**

What counts as a sale, what a sell-out row is worth and who is credited with it is decided once, in gold or in the model, and written down in one
place. The lists that the client decides sit in one cell of the notebook and change through a pull request, so each change has a date and a reason. A split of a
change into causes adds up to the change exactly.

See [the business rules](business-rules.md) and [valuing a row](distributor-files.md#valuing-a-row).

## Semantic model and DAX

**Is each measure right, and is its logic in one place?**

Two sales facts share one set of dimensions behind one switch. Time windows, comparisons and cards are DAX functions, and most measures are one call, so a fix to a window
reaches all of them. Every measure says in its description what it counts and on which basis. A change to a measure is tested by running the used measures
before and after on the same refresh.

See [the model](model.md) and [an open month against last year](examples.md#an-open-month-against-last-year).

## Security and privacy

**What can a person reach, not only what do they see?**

Hiding a page is not security. The rules sit on the fact tables, and tables the sales team may not know about do not exist for them. A user without a row in the
table of users, or with two roles, sees no figure. A test fails when a fact table has no rule in a role. No secret, sign-in name or address is
in the repository.

See [security](security.md) and [a table that no role protects](examples.md#a-table-that-no-role-protects).

## Testing, release and recovery

**What does a green check prove?**

It proves that the business rules give the right answer on invented rows, that a broken file leaves the good figures alone, that every fact is protected, and that the pages of the app send the
queries they should. It does not prove that the source is right; the checks inside the load do that part. A release looks at the last load first, publishes
the model before the app, and stops at the first step that fails. A merged change is undone with a pull request.

See [from a change to production](release.md) and [what each check finds](maintenance.md).

## App and AI assistant engineering

**Can the assistant make up a number?**

It cannot make up a query. The language model picks measures and columns by name, code builds the DAX, and a name outside the catalogue is refused. The query runs as the
signed-in user, so the roles apply. That the answer repeats the figures as they came back is an instruction, not a check, and [the document says
so](app.md#what-the-assistant-does-not-guarantee).

See [the assistant](app.md#ai-assistant) and [a question the assistant may not answer freely](examples.md#a-question-the-assistant-may-not-answer-freely).

## Report and app usability

**Can a manager decide from this, also on a phone?**

A figure never stands alone: it has last year, the plan or a normal month beside it. The lists are ordered by what needs action: which retailer has stopped, which product
runs short, which lot expires next. A colour always means good or bad and never carries the meaning alone. Every report page has a phone layout that a script
measures.

See [the reports](report.md) and [the appearance of the app](app.md#appearance).

## Maintainability and governance

**Can somebody else take this over?**

Each rule has one home. The code points at it, and a check fails when the pointer leads nowhere. Every main decision is recorded with its reason and its
cost.

I work with Claude Code under written rules: it shows a change and waits for a yes, guards block the risky commands, and a result counts only after it was
read back.

See [the working method](working-method.md), [the decisions](decisions.md) and [where a rule goes](maintenance.md#where-a-rule-goes).
