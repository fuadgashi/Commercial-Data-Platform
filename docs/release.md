# From a change to production

[← README](../README.md)

Every change starts on a branch and lands through a pull request ([working-method.md](working-method.md)). After that the path depends on the item.

| Item | Path | Why |
|---|---|---|
| Lakehouse items (`fabric/`) | Git → Dev workspace → deployment pipeline → Prod | a person deploys, because the notebooks have to run as a person |
| model and reports | a GitHub workflow publishes them | no manual step, and a check before it |
| app | published with the Rayfin CLI from `main` | after the model that it reads |

## The Lakehouse items

Only the Dev workspace is connected to Git. The branch of a change runs there before the pull request. After the merge, the changed items go to Prod through the deployment pipeline, so there is one way in
[[fabric-cicd-options]](sources.md#fabric-cicd-options).

Each workspace chooses its own value set of the Variable library once, by hand. A service principal cannot read that library from a notebook [[variable-library-spn]](sources.md#variable-library-spn),
so the load runs as a person.

## The model and the reports

`scripts/release.py` runs in `.github/workflows/release.yml`. The first step that fails stops it.

1. Read the target from the files of the repository. Both reports have to name the same model.
2. **Check the last load.** The latest gold run needs its closing row in `load_log`. If it is missing, a load is running or broke, and a refresh would mix two loads.
3. Compare the id of the published model with the one the reports connect to.
4. Publish the model and the two reports, each with its live connection, with `fabric-cicd` [[fabric-cicd]](sources.md#fabric-cicd) and bind the model to its connection. The release deletes nothing.
5. Refresh the model and wait. The script notes which refreshes existed before, so an older success is never taken for this one.

The decisions are functions in `scripts/release_steps.py`, tested without signing in. The workflow signs in with a federated identity, so no secret is stored. In this copy it starts only by hand and is skipped until
`RELEASE_CLIENT_ID` is set.

## The order

A measure has to exist before a page asks for it: the model first, then the app. A measure is removed in the opposite order.

A change to the model is tested first in Power BI Desktop, then on a test copy of the model that reads the Dev data, and only then released.

## Going back

| What broke | How it is repaired |
|---|---|
| a rule or a measure | a pull request that reverts the change, then the same path again |
| one load | run it again: it rebuilds every table |
| a file | the last good rows are still in use; every version that a load has read is in bronze |
| a table | the history of the Delta table |
| a deleted item | the recycle bin of the workspace first, because Git holds the definition and not the data |
