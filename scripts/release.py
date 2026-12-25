"""Release the semantic model "Commercial-Model" and the reports "Commercial-Analytics" and "Distribution-Analytics".

Runs only in .github/workflows/release.yml, as the release service principal of Contoso, after azure/login signs
in with the federated credential of the branch main. The steps, in this order; the first failure stops the release
with exit 1 and changes nothing after the failed step:
1. Read the report workspace, the ID of the published semantic model and the gold Lakehouse from the repo files.
2. Find the report workspace and the shareable cloud connection of the gold Lakehouse.
   This first call of the Fabric REST API also creates the Fabric token of a new service principal, which the
   SQL analytics endpoint needs before the release check.
3. Release check: stop unless the latest gold run of the Prod data workspace holds a completed row in load_log.
   The SQL login takes its token from the same Azure CLI credential as every other step, never from the
   credential chain of the driver, and the log says whether the SQL token and the Fabric token name the same
   service principal.
4. Stop when the published semantic model has another ID than the thin reports connect to; else take the model
   over, because the bind to the connection needs the owner.
5. Publish the semantic model and the two thin reports with fabric-cicd and bind the semantic model to the
   connection; a failed bind fails the release. Commercial-Model.Report stays out, and the release deletes no item
   of the report workspace.
6. Refresh the semantic model once and wait for the end; a failed refresh fails the release.
"""

from __future__ import annotations

import json
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from release_steps import (
    ENVIRONMENT, EXPRESSIONS, MODEL, PROJECTS, RELEASE_CHECK, ReleaseError, check_load, check_model_id, connection_id,
    parameter_yaml, refresh_result, reports_connection, request_ids, same_identity, source, stage, workspace_id,
)

FABRIC = "https://api.fabric.microsoft.com/v1"
POWER_BI = "https://api.powerbi.com/v1.0/myorg"
FABRIC_SCOPE = "https://api.fabric.microsoft.com/.default"
POWER_BI_SCOPE = "https://analysis.windows.net/powerbi/api/.default"
SQL_SCOPE = "https://database.windows.net/.default"
ITEM_TYPES = ["SemanticModel", "Report"]
HTTP_TIMEOUT = 60
ERROR_BODY_LIMIT = 500
REFRESH_TIMEOUT = 600
REFRESH_POLL = 15
REFRESH_HISTORY_TOP = 10


def call(method: str, url: str, token: str, body: dict[str, Any] | None = None) -> Any:
    """Send one HTTP call with a bearer token and return the JSON body, or None for an empty body."""
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method, headers={  # noqa: S310 - fixed https URLs
        "Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT) as response:  # noqa: S310 - fixed https URLs
            text = response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        reason = error.read().decode("utf-8", errors="replace")[:ERROR_BODY_LIMIT]
        raise ReleaseError(f"{method} {url} returned {error.code}: {reason}") from error
    except urllib.error.URLError as error:
        raise ReleaseError(f"{method} {url} failed: {error.reason}") from error
    return json.loads(text) if text.strip() else None


def list_all(url: str, token: str) -> list[dict[str, Any]]:
    """Return every entry of a paged Fabric list, following continuationUri until the last page."""
    entries: list[dict[str, Any]] = []
    next_url: str | None = url
    while next_url:
        page = call("GET", next_url, token) or {}
        entries.extend(page.get("value", []))
        next_url = page.get("continuationUri")
    return entries


def release_check(server: str, database: str, credential: Any) -> str:
    """Run the release check against the gold Lakehouse with a token of the credential; return complete or incomplete."""
    import mssql_python  # imported here, so the module loads without the driver

    try:
        with mssql_python.connect(server=server, database=database, encrypt="yes",
                                  token_provider=credential) as connection:
            cursor = connection.cursor()
            cursor.execute(RELEASE_CHECK)
            return str(cursor.fetchone()[0])
    except mssql_python.Error as error:
        raise ReleaseError(f"the release check could not read the gold Lakehouse: {error}") from error


def datasets_url(workspace: str) -> str:
    """Return the URL of the semantic models of the report workspace in the Power BI REST API."""
    return f"{POWER_BI}/groups/{workspace}/datasets"


def datasets(workspace: str, token: str) -> dict[str, str]:
    """Return the IDs of the semantic models of the report workspace by name."""
    return {d["name"]: d["id"] for d in call("GET", datasets_url(workspace), token)["value"]}


def refresh_history(workspace: str, dataset: str, token: str) -> list[dict[str, Any]]:
    """Return the newest entries of the refresh history of the semantic model, newest first."""
    query = urllib.parse.urlencode({"$top": REFRESH_HISTORY_TOP})
    return list(call("GET", f"{datasets_url(workspace)}/{dataset}/refreshes?{query}", token)["value"])


def refresh(workspace: str, dataset: str, token: str) -> None:
    """Refresh the semantic model once and wait for the end; stop on a failure or after REFRESH_TIMEOUT seconds."""
    earlier = request_ids(refresh_history(workspace, dataset, token))
    call("POST", f"{datasets_url(workspace)}/{dataset}/refreshes", token, {"notifyOption": "NoNotification"})
    deadline = time.monotonic() + REFRESH_TIMEOUT
    while time.monotonic() < deadline:
        time.sleep(REFRESH_POLL)
        result = refresh_result(refresh_history(workspace, dataset, token), earlier)
        if result == "completed":
            return
        if result != "running":
            raise ReleaseError(result)
    raise ReleaseError(f"the refresh ran longer than {REFRESH_TIMEOUT} seconds")


def main() -> int:
    """Run the release steps in order, print each step, and return 0 when every step succeeds."""
    from azure.identity import AzureCliCredential  # imported here, so the module loads without the libraries
    from fabric_cicd import FabricWorkspace, append_feature_flag, publish_all_items

    credential = AzureCliCredential()

    print("1. Values from the repo files")
    workspace_name, model_id = reports_connection(PROJECTS)
    server, database = source(EXPRESSIONS.read_text(encoding="utf-8"))

    print("2. Report workspace and shareable cloud connection of the gold Lakehouse")
    fabric_token = credential.get_token(FABRIC_SCOPE).token
    workspace = workspace_id(list_all(f"{FABRIC}/workspaces", fabric_token), workspace_name)
    connection = connection_id(list_all(f"{FABRIC}/connections", fabric_token), server, database)

    print("3. Release check against the gold Lakehouse of the Prod data workspace")
    sql_token = credential.get_token(SQL_SCOPE).token
    print(f"   The SQL token and the Fabric token name the same service principal: "
          f"{same_identity(sql_token, fabric_token)}")
    check_load(release_check(server, database, credential))

    print(f"4. Take over the semantic model {MODEL}")
    power_bi_token = credential.get_token(POWER_BI_SCOPE).token
    published = check_model_id(datasets(workspace, power_bi_token), model_id)
    if published:
        call("POST", f"{datasets_url(workspace)}/{published}/Default.TakeOver", power_bi_token)

    print("5. Publish with fabric-cicd and bind to the connection")
    with tempfile.TemporaryDirectory() as staging_dir:
        staging = stage(PROJECTS, parameter_yaml(connection), staging_dir)
        append_feature_flag("enable_strict_semantic_model_binding")
        publish_all_items(FabricWorkspace(
            workspace_id=workspace, environment=ENVIRONMENT, repository_directory=str(staging),
            item_type_in_scope=ITEM_TYPES, token_credential=credential))

    print(f"6. Refresh the semantic model {MODEL}")
    power_bi_token = credential.get_token(POWER_BI_SCOPE).token
    released = datasets(workspace, power_bi_token).get(MODEL)
    if released is None:
        raise ReleaseError(f"the semantic model {MODEL} is missing from the report workspace after publishing")
    refresh(workspace, released, power_bi_token)
    print("Release completed")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ReleaseError as error:
        print(f"Release stopped: {error}", file=sys.stderr)
        sys.exit(1)
