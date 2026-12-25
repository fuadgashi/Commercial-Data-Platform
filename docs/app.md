# The app

[← README](../README.md)

`apps/contoso-app` is a Fabric app in React and TypeScript on the shared model. It opens with a page that says how the period goes. Behind it are sales, products and retailers, partners and profit,
the distributors with a map of the regions, stock, discounts and promotions, plan, import market, and the groups.

## Calculations

A business figure is a measure of the model, so the app and the reports cannot disagree. What a word like *sale* or *short* means is never decided in the app.

The app does work with those figures. Some queries take a share or a difference of two measures, or put a measure under the period that the user picked, and the screen sorts, scales and rounds. That stays limited
to arithmetic on figures of the model. The assistant's queries have a stricter rule: a test fails when one holds a calculation or an aggregation.

## Appearance

- The app has three layouts, for phone, tablet and desktop, a light and a dark theme, and touch targets of at least 44 pixels. `scripts/check-layout.mjs` of the app measures the layouts in a real browser.
- Columns of numbers have equal widths, and the change always carries a sign.
- An error says what happened and offers the next step. An empty result says why it is empty.

The layout script needs a signed-in user, so it runs by hand and not in the checks of a pull request.

## AI assistant

The assistant opens beside the page. It answers questions on the model with Claude on Microsoft Foundry.

1. The browser sends the conversation to a server function. The function adds the instructions and the catalogue and calls the language model once. It reads no data.
2. The language model asks for a lookup: measures, columns, filters, an order.
3. The browser checks every name against the catalogue, builds the DAX and runs it **as the signed-in user**.
4. The rows go back, already formatted as the model formats them. This repeats until there is an answer, for a limited number of rounds.

`scripts/chat-schema.mjs` writes the catalogue from the model's files, and a check fails when it is out of date. A measure's description is therefore part of the product: the assistant chooses by it. The tables of
users, labels and switches are not in it.

**What is logged:** the user's id, the deployment, the number of tokens and the time. Never a question, an answer or a row.

**What is tested.** The test questions build their query on every change, so a measure that disappears fails a test. When an answer is refused, needs too many lookups or is cut off in the middle of
one, the conversation stays usable; tests cover all three.

## What the assistant does not guarantee

- **The text is written by a language model.** It is told to copy every figure from the result, to calculate nothing and to say when no measure answers. Nothing in the code compares the final text with the rows.
  A next step would be a check that looks up each number of the answer in the rows.
- **The test questions check the query, not the answer.** They show that a question *can* be answered, not that the language model picks that query.
- **The user does not see the query.** The panel shows the names it looks up while it works, and then the answer.
- A line in the panel says that the answers come from AI.
