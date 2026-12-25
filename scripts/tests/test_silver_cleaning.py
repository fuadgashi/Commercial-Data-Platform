"""Unit tests for the retailer numbers, the places and the distributor names of notebook_silver_sharepoint. No network, no Fabric."""

import unittest

from test_silver_manufacturers import mappings

RULES = mappings(CITY_PLACE={"TOWN ONE": 1, "TOWN TWO": 2})


class Cleaning(unittest.TestCase):
    def test_a_retailer_number_in_every_form(self):
        numbers = RULES["retailer_numbers"](["7", " 7.0 ", "7.", "7..", "6-", "-6", "007"], {})
        self.assertEqual(numbers, [7, 7, 7, 7, -6, -6, 7])

    def test_no_number_stays_empty(self):
        self.assertEqual(RULES["retailer_numbers"]([None, "", "x", "7.5", "7..5", "..", "9" * 30, "\u00b2"], {}), [None] * 8)

    def test_a_correction_applies_once(self):
        self.assertEqual(RULES["retailer_numbers"](["1", "2", "3"], {1: 2, 2: 3}), [2, 3, 3])

    def test_a_carried_over_row_starts_from_the_original_value(self):
        values = RULES["as_written"](["a", "b", "c", "d"], ["1", "2", "9", "9"], [False, True, True, True], {"b": "1", "c": "5"}, {"c": "6"})
        self.assertEqual(values, ["1", "1", "6", None])

    def test_the_place_of_a_city(self):
        self.assertEqual(RULES["place_ids"](["town one", " TOWN TWO ", "Other", None]), [1, 2, None, None])

    def test_the_name_of_a_distributor(self):
        names = RULES["distributor_names"]([" adatum ", "TAILSPIN", "Other", None], ["Adatum", "Tailspin"])
        self.assertEqual(names, ["Adatum", "Tailspin", "Other", None])


if __name__ == "__main__":
    unittest.main()
