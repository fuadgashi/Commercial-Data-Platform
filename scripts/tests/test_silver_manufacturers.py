"""Unit tests for the manufacturer names of notebook_silver_sharepoint. No network, no Fabric."""

import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
NOTEBOOK = REPO / "fabric/notebook_silver_sharepoint.Notebook/notebook-content.py"


def mappings(**lists):
    """The names of the cell MAPPINGS, with the given lists in place of the lists of the Notebook."""
    cells = [c for c in NOTEBOOK.read_text(encoding="utf-8").split("# CELL ********************") if "\n# MAPPINGS:" in c]
    if len(cells) != 1:
        raise RuntimeError("the Notebook holds no cell MAPPINGS or more than one")
    names = {}
    exec(compile(cells[0], str(NOTEBOOK), "exec"), names)
    names.update(lists)
    return names


class Manufacturers(unittest.TestCase):
    def test_every_spelling_ends_at_one_name(self):
        clean = mappings(MANUFACTURER_NAME=[("Maker Ltd.", "Maker Ltd"), ("Maker Ltd", "Maker")])["clean_manufacturers"]
        self.assertEqual(clean(["Maker Ltd.", "maker  ltd", "MAKER", "Maker"]), ["Maker"] * 4)

    def test_a_name_outside_the_list_and_an_empty_name_stay(self):
        clean = mappings(MANUFACTURER_NAME=[("Maker Ltd", "Maker")])["clean_manufacturers"]
        self.assertEqual(clean(["Other  Co", None]), ["Other  Co", None])

    def test_two_names_that_name_each_other_end(self):
        clean = mappings(MANUFACTURER_NAME=[("Maker A", "Maker B"), ("Maker B", "Maker A")])["clean_manufacturers"]
        self.assertEqual(len(clean(["Maker A", "Maker B"])), 2)

    def test_a_clean_name_of_the_list_of_the_notebook_stays(self):
        cell = mappings()
        ends = cell["manufacturer_names"]().values()
        self.assertEqual(cell["clean_manufacturers"](ends), list(ends))


if __name__ == "__main__":
    unittest.main()
