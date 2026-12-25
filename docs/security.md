# Security

[← README](../README.md)

## The table of users

`security` has a row for each user and scope: the sign-in name, the language, the privilege, and for one privilege the customer types and stores the user may see. A builder uploads it as a file, and the
load carries it to the model. The repository holds no sign-in name, and the reader of the files writes this one feed to its own table only, never to the table of all cells.

`User Privilege` returns the privilege of the signed-in user. It returns blank when the user has no row, or rows with more than one privilege.

## The roles

| Role | Privilege | Sees |
|---|---|---|
| `Admin` | `Admin` | everything |
| `Admin` | `SalesMarketing` | Contoso's own figures only for the user's customer types and stores; the sell-out, plan and market whole |
| `Sales` | `Agent` | the sell-out, the plan and the market; nothing from Contoso's books |
| `Sales` | `FieldRep` | the same, but only the lines that the representatives are credited with |

- **The rules sit on the facts**, not on the dimensions. A rule on the customer would also remove the sell-out, which has no customer.
- **They fail closed.** Each rule names the privileges it serves and ends in `FALSE()`. No row, two privileges or an unknown one show no figure
  ([the example](examples.md#a-table-that-no-role-protects)).
- **For the sales team, whole tables do not exist.** Object-level security removes the payments, credit notes, balances, customers and stock, and with them every measure built on them. They
  are gone, not blank [[ols]](sources.md#ols).
- **`sell_in` is the exception.** It has a row rule that no row passes, because the measures with the switch name that table and would break without it. Its columns with customers, amounts
  and costs are hidden as well.

One thing remains visible on purpose: a user with `SalesMarketing` sees the *names* of other customers in a filter, with no figure behind them.

## Access

- Access belongs to groups, never to a workspace role for a reader. Each group gets one report.
- The app reads the model as the signed-in user, so the same roles apply. It opens only for the two privileges of `Admin`; everybody else sees one page that says so.
- No secret is stored: Fabric connections hold the credentials of the sources, and the release signs in with a federated identity.

## Testing the roles

A check reads the roles on every pull request ([maintenance.md](maintenance.md)). Whether the *right* rows show is tested by hand with "View as": one user of each privilege, one without a row and one
with an unknown privilege.
