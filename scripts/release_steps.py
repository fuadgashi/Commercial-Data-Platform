"""The rules of the release that need no network: read the values from the repo files and decide each check.

scripts/release.py calls these functions; scripts/tests/test_release_steps.py tests them without signing in.
Every value has one home in the repo:
- the report workspace and the ID of the published semantic model: the byConnection in definition-liveConnect.pbir of
  the two thin reports, which must name the same workspace and the same ID;
- the SQL analytics endpoint and the Lakehouse: pServer and pDatabase in expressions.tmdl.
Commercial-Model.Report, the report of the project of the model, stays out of the release.
"""

from __future__ import annotations

import base64
import json
import re
import shutil
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
MODEL = "Commercial-Model"
MODEL_FOLDER = f"{MODEL}.SemanticModel"
MODEL_REPORT = f"{MODEL}.Report"
REPORTS = ("Commercial-Analytics.Report", "Distribution-Analytics.Report")
ITEMS = (MODEL_FOLDER, *REPORTS)
PROJECTS = ROOT / "reports"
EXPRESSIONS = PROJECTS / MODEL_FOLDER / "definition" / "expressions.tmdl"
# The local cache of Desktop stays out of the release
STAGING_IGNORE = shutil.ignore_patterns(".pbi")
# In the repo, definition.pbir of a thin report reads the model of the repo, so Desktop opens the report without the service;
# LIVE holds the live connection, which the release publishes as definition.pbir
LIVE = "definition-liveConnect.pbir"
ENVIRONMENT = "PROD"

# The last Notebook of the gold load writes started, then completed, for each run
RELEASE_CHECK = (
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.load_log WHERE status = 'completed' "
    "AND run_id = (SELECT TOP 1 run_id FROM dbo.load_log ORDER BY run_time DESC)) "
    "THEN 'complete' ELSE 'incomplete' END AS last_gold_run"
)

WORKSPACE_IN_CONNECTION = re.compile(r"/v1\.0/myorg/([^;\"]+)\"?;", re.IGNORECASE)
MODEL_ID_IN_CONNECTION = re.compile(r"semanticmodelid=([0-9a-f-]{36})", re.IGNORECASE)
PARAMETER = re.compile(r'^expression (\w+) = "([^"]*)"', re.MULTILINE)


class ReleaseError(Exception):
    """A step of the release failed; the message names the step and the cause."""


def live_connection(pbir_text: str, report: str) -> tuple[str, str]:
    """Return the workspace name and the semantic model ID that a thin report connects to."""
    connection = json.loads(pbir_text).get("datasetReference", {}).get("byConnection", {}).get("connectionString", "")
    workspace = WORKSPACE_IN_CONNECTION.search(connection)
    model = MODEL_ID_IN_CONNECTION.search(connection)
    if not workspace or not model:
        raise ReleaseError(f"{report}/{LIVE} names no workspace or no semantic model ID")
    return workspace.group(1), model.group(1).lower()


def reports_connection(root: Path | str) -> tuple[str, str]:
    """Return the one workspace and model ID of every thin report; stop when the reports differ."""
    found = {live_connection((Path(root) / name / LIVE).read_text(encoding="utf-8"), name)
             for name in REPORTS}
    if len(found) != 1:
        raise ReleaseError("the thin reports connect to different workspaces or semantic models")
    return found.pop()


def source(expressions_text: str) -> tuple[str, str]:
    """Return pServer and pDatabase of the semantic model: the SQL analytics endpoint and the Lakehouse."""
    found = dict(PARAMETER.findall(expressions_text))
    if not found.get("pServer") or not found.get("pDatabase"):
        raise ReleaseError("expressions.tmdl holds no pServer or no pDatabase")
    return found["pServer"], found["pDatabase"]


def one_id(entries: Iterable[dict[str, Any]], what: str) -> str:
    """Return the ID of the one entry; stop when no entry or more than one entry matches."""
    ids = [str(entry["id"]) for entry in entries]
    if len(ids) != 1:
        raise ReleaseError(f"{len(ids)} {what} match, not 1")
    return ids[0]


def workspace_id(workspaces: Iterable[dict[str, Any]], name: str) -> str:
    """Return the ID of the one workspace with the name that the live report connects to."""
    return one_id((w for w in workspaces if w.get("displayName") == name), f"workspaces named {name}")


def connection_id(connections: Iterable[dict[str, Any]], server: str, database: str) -> str:
    """Return the ID of the one shareable cloud connection whose path is the endpoint followed by ;<Lakehouse>."""
    path = f"{server};{database}".lower()
    return one_id(
        (c for c in connections
         if c.get("connectivityType") == "ShareableCloud"
         and str(c.get("connectionDetails", {}).get("path", "")).lower() == path),
        "shareable cloud connections of the gold Lakehouse")


def check_model_id(published: dict[str, str], expected: str) -> str | None:
    """Return the ID of the published semantic model, or None before the first release.

    Stop when the published model has another ID than the thin reports connect to: the release would leave
    the reports on a model that no longer exists.
    """
    found = published.get(MODEL)
    if found is not None and found.lower() != expected:
        raise ReleaseError(f"the published semantic model {MODEL} has another ID than the thin reports connect to")
    return found


def check_load(result: str) -> None:
    """Stop unless the latest gold run of the Prod data workspace holds a completed row."""
    if result != "complete":
        raise ReleaseError("the latest gold run holds no completed row in load_log: a load runs or failed")


def token_identity(token: str) -> tuple[str, str]:
    """Return the tenant and the object ID that an access token names, read from the payload without a check."""
    try:
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return str(claims["tid"]), str(claims["oid"])
    except (IndexError, ValueError, KeyError) as error:
        raise ReleaseError("an access token holds no tenant or object ID") from error


def same_identity(first: str, second: str) -> str:
    """Return match when two access tokens name the same tenant and object ID, else differ."""
    return "match" if token_identity(first) == token_identity(second) else "differ"


def parameter_yaml(connection: str) -> str:
    """Return the parameter.yml of fabric-cicd: bind every semantic model to the connection.

    The value is written as a JSON string, which YAML reads as the same string.
    """
    return (
        "semantic_model_binding:\n"
        "  default:\n"
        "    connection_id:\n"
        f"      {ENVIRONMENT}: {json.dumps(connection)}\n"
    )


def stage(root: Path | str, parameters: str, staging_dir: Path | str) -> Path:
    """Copy the items and parameter.yml into the staging folder, each thin report with its live connection; return the folder."""
    staging = Path(staging_dir)
    for name in ITEMS:
        folder = Path(root) / name
        if not (folder / ".platform").is_file():
            raise ReleaseError(f"{name} holds no .platform file")
        shutil.copytree(folder, staging / name, ignore=STAGING_IGNORE)
        if name in REPORTS:
            (staging / name / LIVE).replace(staging / name / "definition.pbir")
    (staging / "parameter.yml").write_text(parameters, encoding="utf-8")
    return staging


def request_ids(history: Sequence[dict[str, Any]]) -> set[str]:
    """Return the request IDs of the refreshes in the refresh history."""
    return {str(entry["requestId"]) for entry in history if entry.get("requestId")}


def refresh_result(history: Sequence[dict[str, Any]], earlier: set[str]) -> str:
    """Return "running", "completed" or the reason of a failure for the newest refresh outside the earlier requests.

    The history lists the newest refreshes first; while the history lists no refresh outside the earlier requests,
    the refresh of the release counts as running.
    """
    for entry in history:
        if not entry.get("requestId") or entry["requestId"] in earlier:
            continue
        status = entry.get("status")
        if status == "Unknown":
            return "running"
        if status == "Completed":
            return "completed"
        reason = entry.get("serviceExceptionJson", "")
        return f"the refresh ended with the status {status} {reason}".rstrip()
    return "running"
