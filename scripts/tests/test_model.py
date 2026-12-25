"""Checks of the semantic model and the reports that a refresh would not report as an error.

The tests read the project files as text: no Power BI, no package, no connection.
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPORTS = ROOT / "reports"
MODEL = REPORTS / "Commercial-Model.SemanticModel" / "definition"
FACTS = ("sell_in", "sell_out", "plan", "customs_import", "payment", "credit_note", "balance", "receivable_movement",
         "store_stock", "store_stock_lot", "stock")
FIXED_DATE = re.compile(r"datetime'\d{4}-")


def read(path):
    return path.read_text(encoding="utf-8").replace("\r\n", "\n")


def objects(name):
    """The DAX and the properties of every measure of one table, by name, without the comments."""
    text = "\n".join(line for line in read(MODEL / "tables" / f"{name}.tmdl").split("\n") if not re.match(r"\s*(///|//|--)", line))
    parts = re.split(r"\n\tmeasure ", text)[1:]
    return {(m := re.match(r"'((?:[^']|'')+)'|(\S+)", part)).group(1) or m.group(2): part for part in parts}


class Roles(unittest.TestCase):
    def test_every_role_protects_every_fact(self):
        """A fact without a rule shows every row, also to a user who holds no row in the table of users."""
        for role in sorted((MODEL / "roles").glob("*.tmdl")):
            permissions = re.split(r"\n\ttablePermission ", read(role))[1:]
            rules = {re.match(r"\w+", p).group(0): p for p in permissions}
            for fact in FACTS:
                with self.subTest(role=role.stem, fact=fact):
                    self.assertIn(fact, rules)
                    rule = rules[fact]
                    closed = "metadataPermission: none" in rule or "FALSE()" in rule
                    self.assertTrue(closed, "the rule has no branch that shows nothing")


class Reports(unittest.TestCase):
    def test_no_slicer_keeps_a_fixed_date(self):
        """A saved end date hides every later day, and nobody sees an error."""
        kept = []
        for path in REPORTS.glob("*.Report/definition/**/visual.json"):
            visual = json.loads(read(path)).get("visual", {})
            if visual.get("visualType") == "slicer" and FIXED_DATE.search(json.dumps(visual.get("objects", {}))):
                kept.append(path.relative_to(REPORTS).as_posix())
        self.assertEqual(kept, [])

    def test_both_reports_read_one_model(self):
        for file in ("definition.pbir", "definition-liveConnect.pbir"):
            texts = {read(REPORTS / f"{name}.Report" / file) for name in ("Commercial-Analytics", "Distribution-Analytics")}
            self.assertEqual(len(texts), 1, file)

    def test_both_reports_open_without_the_service(self):
        """The .pbip file opens definition.pbir, which must lead to the model of the repo."""
        for name in ("Commercial-Analytics", "Distribution-Analytics"):
            folder = REPORTS / f"{name}.Report"
            path = json.loads(read(folder / "definition.pbir"))["datasetReference"]["byPath"]["path"]
            self.assertEqual((folder / path).resolve(), MODEL.parent.resolve())


class Measures(unittest.TestCase):
    def test_every_measure_has_a_description(self):
        """The assistant chooses a measure by its description."""
        text = read(MODEL / "tables" / "measure.tmdl")
        bare = re.findall(r"(?<!\n)\n\n\tmeasure '?([^'=\n]+)", text)
        self.assertEqual(bare, [])


if __name__ == "__main__":
    unittest.main()
