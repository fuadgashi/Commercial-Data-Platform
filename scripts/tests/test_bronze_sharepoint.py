"""Unit tests for the copy rules of notebook_bronze_sharepoint, on invented files. No network, no Fabric."""

import ast
import datetime as dt
import hashlib
import unittest
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[2] / "fabric"
T1, T2, T3 = (dt.datetime(2026, 1, day, tzinfo=dt.timezone.utc) for day in (1, 2, 3))


def cells(notebook):
    return (WORKSPACE / f"{notebook}.Notebook/notebook-content.py").read_text(encoding="utf-8").split("# CELL ********************")


def rules():
    found = [c for c in cells("notebook_bronze_sharepoint") if "\n# RULES:" in c]
    if len(found) != 1:
        raise RuntimeError("the Notebook holds no cell RULES or more than one")
    names = {"hashlib": hashlib, "COPY": "sharepoint_copy"}
    exec(compile(found[0], "notebook_bronze_sharepoint", "exec"), names)
    return names


def value(notebook, name):
    """The literal value of one list or dictionary of a Notebook."""
    for cell in cells(notebook):
        for node in ast.parse(cell).body:
            if isinstance(node, ast.Assign) and node.targets[0].id == name:
                return ast.literal_eval(node.value)
    raise RuntimeError(f"{notebook} holds no {name}")


def file(modified=T1, size=3, name="a.xlsx", folder="F"):
    return {"folder": folder, "file_name": name, "file_modified": modified, "file_size": size}


class Copies(unittest.TestCase):
    def setUp(self):
        self.rules, self.versions = rules(), []

    def add(self, listed, content):
        version, new = self.rules["add_version"](listed, content, self.versions, "run", T3)
        self.rules["set_current"](version, self.versions)
        return version, new

    def test_a_held_file_is_not_read_again(self):
        self.add(file(), b"one")
        held = self.rules["held_version"]
        self.assertIsNotNone(held(file(), self.versions))
        self.assertIsNone(held(file(T2), self.versions))
        self.assertIsNone(held(file(size=4), self.versions))
        self.assertIsNone(held(file(folder="G"), self.versions))

    def test_a_file_without_a_time_is_read_again(self):
        self.add(file(None), b"one")
        self.assertIsNone(self.rules["held_version"](file(None), self.versions))

    def test_a_changed_file_gets_a_path_of_its_own(self):
        first, _ = self.add(file(), b"one")
        second, new = self.add(file(T2), b"two")
        self.assertTrue(new)
        self.assertNotEqual(first["copy_path"], second["copy_path"])
        self.assertEqual([v["is_current"] for v in self.versions], [False, True])

    def test_the_same_bytes_stay_one_version(self):
        self.add(file(), b"one")
        version, new = self.add(file(T2), b"one")
        self.assertFalse(new)
        self.assertEqual((len(self.versions), version["file_modified"]), (1, T2))

    def test_a_missing_file_keeps_its_versions_and_its_first_time(self):
        self.add(file(), b"one")
        self.add(file(T2), b"two")
        mark = self.rules["mark_missing"]
        self.assertEqual(len(mark([], set(), self.versions, T1)), 1)
        mark([], set(), self.versions, T3)
        self.assertEqual([v["missing_since"] for v in self.versions], [T1, T1])
        self.rules["set_current"](self.versions[1], self.versions)
        self.assertEqual([v["missing_since"] for v in self.versions], [None, None])

    def test_a_failed_folder_marks_no_file_missing(self):
        self.add(file(folder="F/sub"), b"one")
        for failed in ({"F"}, {"F/sub"}):
            self.assertEqual(self.rules["mark_missing"]([], failed, self.versions, T1), [])

    def test_bronze_copies_the_folders_that_silver_reads(self):
        feeds = [f for f in value("notebook_silver_sharepoint", "FEEDS") if not f.get("bronze_folder")]
        self.assertEqual(value("notebook_bronze_sharepoint", "FOLDERS"), {f["folder"]: bool(f.get("subfolders")) for f in feeds})


if __name__ == "__main__":
    unittest.main()
