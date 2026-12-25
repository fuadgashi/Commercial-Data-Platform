# Four worked examples

[← README](../README.md)

How a risk becomes a rule, and the rule a test. Each example names the code, so it can be followed line by line.

## A broken replacement file

**The risk.** During a month a distributor sends running files. After the month it sends one file that replaces them. One day that file is damaged, or holds only half of
the month. A simple load would either count the month twice, or replace good figures with a hole.

**The rule.** Each day of sales counts from exactly one file. A file that cannot be read replaces nothing. A month that silver already holds and that
comes back with less than 90 percent of its rows or its quantity stops the run before anything is written.

**The code.** `covered_rows` decides which file owns each day, and marks the other rows with a reason instead of deleting them. `shrunken_months` compares the
new tables with the ones silver holds. Both are in `notebook_silver_sharepoint`.

**The proof.** The tests run the whole notebook on invented workbooks, with the Lakehouse held in memory (`scripts/tests_silver/test_files.py`):

- `test_a_broken_monthly_file_leaves_the_weekly_files_counted` loads three weeks and then a damaged month, twice. The three weeks stay, and the run ends with an error. When the
  repaired file arrives, the month replaces them.
- `test_a_smaller_month_stops_the_run_and_a_small_correction_does_not` shows where the line is.
- `test_a_confirmed_drop_passes` shows the way out when the drop is real: a person confirms it for one run.

**What it costs.** Somebody has to look when the check is wrong. I prefer that to a wrong month that nobody notices.

## A table that no role protects

**The risk.** The model gets a new fact table. Every report works. But the table has no rule in the role of the sales team, and Power BI shows every row of a table without a
rule. Nothing turns red.

**The rule.** Access fails closed. Every role names every fact table, and each rule ends in a branch that shows nothing. A user with no row in the table
of users, with two different privileges or with an unknown one sees no figure.

**The code.** The roles `Admin` and `Sales` in `reports/Commercial-Model.SemanticModel/definition/roles/`. Tables that the sales team may not know about are removed with
object-level security; the others carry a row rule.

**The proof.** `test_every_role_protects_every_fact` in `scripts/tests/test_model.py` reads both roles as text and fails when a fact is missing or a rule has no closed
branch. It runs without Power BI, on every pull request.

**What it does not prove.** That a rule is the right one. That is tested by hand with "View as", with one user of each privilege, one without a row and one with an
unknown privilege.

## An open month against last year

**The risk.** On the 10th of a month, a report compares ten days of sales with the whole same month of last year. Every distributor looks like it is
failing until the last day.

**The rule.** The measures hold two comparisons, and the name says which. With `YTD` at the end, both years are cut at the same day. Without it, last year counts for the whole
selected period, which is right for a closed period and for a line that shows where the month has to end.

**The code.** Two functions carry it: `YearToDay` cuts at today, and `PrevYear` moves the window back one year. `Index Sales Value Actual/Prior YTD` is
`YearToDay` around `PrevYear`; `Index Sales Value Actual/Prior` leaves the outer cut away. The description of each measure states the window.

**The proof.** The queries of the app have tests that name what they must ask for, so a page that changes from one comparison to the other fails. A slicer that saved a fixed end date
would quietly bring the problem back, so `test_no_slicer_keeps_a_fixed_date` fails on one.

**What it costs.** A reader who sees both has to read the title. In an open month the comparison without `YTD` reads low.

## A question the assistant may not answer freely

**The risk.** A user asks the assistant "how much did we lose on retailers that left?". A language model that writes its own query can return a number that looks right and
is not. A model that calculates in its head can do the same without a query.

**The rule.** The language model chooses, code writes. It names measures, columns and filters from a catalogue, and calls a tool. A name outside the catalogue is an error that goes back
to the model. If no measure answers the question, the assistant has to say so.

**The code.** `scripts/chat-schema.mjs` in the app writes the catalogue from the model. `dax-builder.ts` checks each name, escapes each value and builds the query. The browser runs it as
the signed-in user, so the roles decide what comes back.

**The proof.** `dax-builder.spec.ts` builds the query for each test question in `chat-questions.fixture.ts`, so a measure that leaves the model breaks the test. The
same file checks that no built query holds a calculation. `chat-session.spec.ts` covers the ends that are easy to forget: a refusal, too many lookups, and an answer cut off in the
middle of a lookup.

**What stays open.** The final sentence is written by the language model. It is told to copy each figure and to calculate nothing, and nothing in the code verifies
that ([app.md](app.md#what-the-assistant-does-not-guarantee)).
