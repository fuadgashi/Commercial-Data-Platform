"""Unit tests of scripts/release_steps.py: the rules of the release, without signing in or a network call.

Run: python -m unittest discover -b -s scripts/tests
"""

from __future__ import annotations

import base64
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import release_steps as steps  # noqa: E402

SERVER = "endpoint.example"


def token(tenant: str, principal: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"tid": tenant, "oid": principal}).encode()).decode().rstrip("=")
    return f"header.{payload}.signature"


def pbir(connection: str) -> str:
    return json.dumps({"datasetReference": {"byConnection": {"connectionString": connection}}})


class RepoValues(unittest.TestCase):
    def test_thin_reports_of_the_repo_share_one_model(self):
        name, model = steps.reports_connection(steps.PROJECTS)
        self.assertTrue(name)
        self.assertEqual(len(model), 36)

    def test_reports_that_differ_stop(self):
        with tempfile.TemporaryDirectory() as root:
            for number, name in enumerate(steps.REPORTS):
                (Path(root) / name).mkdir()
                (Path(root) / name / steps.LIVE).write_text(
                    pbir(f"Data Source=x://h/v1.0/myorg/W;semanticmodelid={number}0000000-0000-4000-8000-000000000001"))
            with self.assertRaises(steps.ReleaseError):
                steps.reports_connection(root)

    def test_model_report_stays_out(self):
        self.assertNotIn(steps.MODEL_REPORT, steps.ITEMS)
        self.assertEqual(steps.ITEMS[0], steps.MODEL_FOLDER)

    def test_source_of_the_repo(self):
        server, database = steps.source(steps.EXPRESSIONS.read_text(encoding="utf-8"))
        self.assertTrue(server)
        self.assertEqual(database, "gold")

    def test_quoted_workspace_name(self):
        text = pbir('Data Source="x://host/v1.0/myorg/Two Words";initial catalog=m;'
                    "semanticmodelid=A0000000-0000-4000-8000-00000000000A")
        self.assertEqual(steps.live_connection(text, "r"), ("Two Words", "a0000000-0000-4000-8000-00000000000a"))

    def test_by_path_report_stops(self):
        text = json.dumps({"datasetReference": {"byPath": {"path": "../m.SemanticModel"}}})
        with self.assertRaises(steps.ReleaseError):
            steps.live_connection(text, "r")

    def test_missing_parameter_stops(self):
        with self.assertRaises(steps.ReleaseError):
            steps.source('expression pServer = "a" meta []\n')


class Lookups(unittest.TestCase):
    def test_one_workspace(self):
        found = steps.workspace_id([{"id": "1", "displayName": "Contoso"}, {"id": "2", "displayName": "Contoso Prod"}],
                                   "Contoso")
        self.assertEqual(found, "1")

    def test_no_workspace_stops(self):
        with self.assertRaises(steps.ReleaseError):
            steps.workspace_id([{"id": "2", "displayName": "Contoso Prod"}], "Contoso")

    def test_connection_by_path(self):
        connections = [
            {"id": "a", "connectivityType": "ShareableCloud", "connectionDetails": {"path": f"{SERVER.upper()};gold"}},
            {"id": "b", "connectivityType": "ShareableCloud", "connectionDetails": {"path": f"{SERVER};silver"}},
            {"id": "c", "connectivityType": "PersonalCloud", "connectionDetails": {"path": f"{SERVER};gold"}},
        ]
        self.assertEqual(steps.connection_id(connections, SERVER, "gold"), "a")

    def test_two_connections_stop(self):
        same = {"connectivityType": "ShareableCloud", "connectionDetails": {"path": f"{SERVER};gold"}}
        with self.assertRaises(steps.ReleaseError):
            steps.connection_id([{"id": "a", **same}, {"id": "b", **same}], SERVER, "gold")


class Checks(unittest.TestCase):
    def test_complete_load_passes(self):
        steps.check_load("complete")

    def test_incomplete_load_stops(self):
        with self.assertRaises(steps.ReleaseError):
            steps.check_load("incomplete")

    def test_model_id_matches(self):
        self.assertEqual(steps.check_model_id({steps.MODEL: "ABC"}, "abc"), "ABC")

    def test_first_release_has_no_model(self):
        self.assertIsNone(steps.check_model_id({}, "abc"))

    def test_other_model_id_stops(self):
        with self.assertRaises(steps.ReleaseError):
            steps.check_model_id({steps.MODEL: "other"}, "abc")

    def test_release_check_reads_the_latest_run(self):
        self.assertIn("ORDER BY run_time DESC", steps.RELEASE_CHECK)
        self.assertIn("status = 'completed'", steps.RELEASE_CHECK)


class Staging(unittest.TestCase):
    def test_parameter_yaml_binds_prod(self):
        self.assertEqual(steps.parameter_yaml("id-1"),
                         'semantic_model_binding:\n  default:\n    connection_id:\n      PROD: "id-1"\n')

    def test_stage_copies_items_without_local_files(self):
        with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as out:
            for name in steps.ITEMS:
                folder = Path(root) / name
                (folder / ".pbi").mkdir(parents=True)
                (folder / ".pbi" / "cache.abf").write_text("x")
                (folder / ".platform").write_text("{}")
                (folder / "definition.pbir").write_text("local")
                if name in steps.REPORTS:
                    (folder / steps.LIVE).write_text("live")
            staging = steps.stage(root, "p", out)
            for name in steps.ITEMS:
                self.assertTrue((staging / name / ".platform").is_file())
                self.assertFalse((staging / name / ".pbi").exists())
                self.assertFalse((staging / name / steps.LIVE).exists())
            for name in steps.REPORTS:
                self.assertEqual((staging / name / "definition.pbir").read_text(), "live")
            self.assertEqual((staging / "parameter.yml").read_text(encoding="utf-8"), "p")

    def test_item_without_platform_stops(self):
        with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as out:
            with self.assertRaises(steps.ReleaseError):
                steps.stage(root, "p", out)


class Refresh(unittest.TestCase):
    def test_new_refresh_completed(self):
        history = [{"requestId": "new", "status": "Completed"}, {"requestId": "old", "status": "Completed"}]
        self.assertEqual(steps.refresh_result(history, {"old"}), "completed")

    def test_no_new_refresh_runs(self):
        self.assertEqual(steps.refresh_result([{"requestId": "old", "status": "Completed"}], {"old"}), "running")

    def test_failed_refresh_names_the_status(self):
        result = steps.refresh_result([{"requestId": "new", "status": "Failed", "serviceExceptionJson": "e"}], set())
        self.assertEqual(result, "the refresh ended with the status Failed e")


class TokenIdentity(unittest.TestCase):
    def test_same_principal_matches(self):
        self.assertEqual(steps.same_identity(token("tenant-a", "app-a"), token("tenant-a", "app-a")), "match")

    def test_other_principal_differs(self):
        self.assertEqual(steps.same_identity(token("tenant-a", "app-a"), token("tenant-a", "app-b")), "differ")

    def test_token_without_payload_stops(self):
        with self.assertRaises(steps.ReleaseError):
            steps.token_identity("not-a-token")


if __name__ == "__main__":
    unittest.main()
