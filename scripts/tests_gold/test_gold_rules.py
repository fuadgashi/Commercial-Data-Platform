"""Unit tests for the rules of notebook_gold_distributor on invented rows. No network, no Fabric.

Runs the cells MAPPINGS and RULES of the Notebook as the cells stand in fabric/. A test that needs a mapping list
replaces the list with an invented one, so a change of Contoso's lists breaks no test; only the class Lists reads the
lists of the Notebook. Run with the packages of scripts/tests_gold/requirements.txt.
"""

import ast
import datetime as dt
import unittest
from pathlib import Path

import pandas as pd
import pyarrow as pa

REPO = Path(__file__).resolve().parents[2]
NOTEBOOK = REPO / "fabric/notebook_gold_distributor.Notebook/notebook-content.py"
FABRIC_ONLY = {"notebookutils", "deltalake", "requests"}
DAY = dt.date
TODAY = DAY(2030, 6, 15)


def notebook_code():
    """The imports, the cells MAPPINGS and RULES, and the two functions that wait for the refresh."""
    source = NOTEBOOK.read_text(encoding="utf-8")
    nodes = ast.parse(source).body
    imports = [n for n in nodes if isinstance(n, (ast.Import, ast.ImportFrom))
               and (n.module if isinstance(n, ast.ImportFrom) else n.names[0].name).split(".")[0] not in FABRIC_ONLY]
    cells = [c for c in source.split("# CELL ********************") if "\n# MAPPINGS:" in c or "\n# RULES:" in c]
    if len(cells) != 2:
        raise RuntimeError("the Notebook holds no cell MAPPINGS or no cell RULES")
    waits = [n for n in nodes if isinstance(n, ast.FunctionDef) and n.name in ("refresh_entry", "wait_for_refresh")]
    limits = [n for n in nodes if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) in ("REFRESH_TIMEOUT_SECONDS", "POLL_SECONDS")]
    parts = [ast.Module(imports, []), *(ast.parse(c) for c in cells), ast.Module(limits + waits, [])]
    return [compile(p, str(NOTEBOOK), "exec") for p in parts]


CODE = notebook_code()
LISTS = {
    "DISTRIBUTORS": [("Fabrikam", "C1", "C1", None), ("Litware", "C2", "C2", 11), ("Proseware", "C3", "C3", None),
                     ("Adatum", "C4", "C4", None), ("Tailspin", None, "C2", None)],
    "ITEM_CODE": [("ITEM-AAA", "77", "101", "102", "103", "104")],
    "PRODUCT_CODE": [("Adatum", "900", "extra", "ITEM-BBB"), ("Adatum", "900", "mite", "ITEM-AAA")],
    "PRODUCT_NAME": [("Proseware", "Product  B", "ITEM-BBB")],
    "UNITS_PER_PACK": {"ITEM-BBB": 10},
    "TWIN_ITEM_CODE": {"ITEM-ALT": "ITEM-AAA"},
    "TAILSPIN_DEPOT_TAX_NO": 1000000999,
    "PLAN_YEAR": 2030,
    "PLAN_CLOSING_DAYS": {DAY(2030, 1, 1)},
    "RELATED_CUSTOMERS": {"C9"},
    "PRODUCT_GROUP": [("ITEM-AAA", "Group A", "Group M")],
    "MARKET_FAMILY": [("Generic A", "Family A", "A01", None)],
    "FINISHED_GOODS_STORE": {"S1": "own"},
    "TERRITORY": [(1, "Agent 1", "Rep 1")],
    "PLACE_SAME_NAME": {"Old name": "New name"},
    "CREDIT_NOTE_ACCOUNTS": {"4000"},
}


def rules(**lists):
    """The functions of the Notebook, with the invented lists."""
    space = {}
    for part in CODE:
        exec(part, space)
    space.update(LISTS, **lists)
    return space


RULES = rules()
ITEMS = pd.DataFrame({"item_no": ["ITEM-AAA", "ITEM-ALT", "ITEM-BBB"], "unit_price": [9.0, 9.0, 5.0], "unit_cost": [3.0, 3.0, 2.0]})


def frame(rows, **defaults):
    return pd.DataFrame([{**defaults, **row} for row in rows])


def empty(**kinds):
    return pd.DataFrame({name: pd.Series(dtype=kind) for name, kind in kinds.items()})


class SellOut(unittest.TestCase):
    invoices = [("I1", DAY(2030, 1, 10), 3.0), ("I2", DAY(2030, 2, 10), 4.0)]

    def build(self, rows, buyers=(), memos=(), wholesale_erp=(), customer="C2", with_vat=0):
        """The gold rows of the sell-out rows, by row number; a Proseware row stands in every run, as in every load."""
        base = dict(distributor="Litware", period=DAY(2030, 3, 1), date=DAY(2030, 3, 5), product_code="101", product_name="Product A",
                    quantity=2.0, place_id=None, client_code=None, client_name="Client", tax_no=1000000005, document_no="D", file_name="f",
                    excluded_reason=None, blocking=False)
        rows = [dict(row, row_number=n) for n, row in enumerate(rows, start=1)]
        rows.append(dict(distributor="Proseware", product_code=None, product_name="product b", quantity=30.0, row_number=0))
        lines = frame([dict(document_no=d, posting_date=p, unit_price=u) for d, p, u in self.invoices],
                      sell_to_customer_no=customer, type=2, no="ITEM-AAA", quantity=1.0, vat_percent=10.0)
        memo_lines = frame([dict(document_no=m[0]) for m in memos], type=2, no="ITEM-AAA", quantity=1.0, unit_price=4.0) if memos else \
            empty(document_no=object, type=int, no=object, quantity=float, unit_price=float)
        memo_headers = frame([dict(document_no=m[0], type=m[1], applies_to_doc_no=m[2]) for m in memos], applies_to_doc_type=2) if memos else \
            empty(document_no=object, type=object, applies_to_doc_type=int, applies_to_doc_no=object)
        issues = frame([dict(id=n, document_date=k[0]) for n, k in enumerate(wholesale_erp)], partner_id=11, document_type_id=1) if wholesale_erp else \
            empty(id=int, partner_id=int, document_type_id=int, document_date=object)
        issue_lines = frame([dict(goods_issue_id=n, selling_price=k[1]) for n, k in enumerate(wholesale_erp)], item_id=77, quantity=1.0,
                            vat_percent=10.0) if wholesale_erp else \
            empty(goods_issue_id=int, item_id=int, quantity=float, selling_price=float, vat_percent=float)
        out = RULES["build_sell_out"](
            frame(rows, **base),
            frame([dict(client_name=n, place_id=p, tax_no=v) for n, p, v in buyers], excluded_reason=None, blocking=False) if buyers else
            empty(client_name=object, place_id=float, tax_no=float, excluded_reason=object, blocking=bool),
            ITEMS, lines, frame([dict(document_no=d) for d, _, _ in self.invoices], prices_including_vat=with_vat),
            memo_lines, memo_headers, issues, issue_lines, TODAY)
        return out.set_index("row_number")

    def test_item_by_code_by_word_and_by_name(self):
        out = self.build([dict(), dict(distributor="Adatum", product_code="900", product_name="X Extra"),
                          dict(distributor="Adatum", product_code="900", product_name="X Mite"), dict(product_code="555", product_name="?")])
        self.assertEqual(out.loc[[1, 2, 3, 0], "item_no"].tolist(), ["ITEM-AAA", "ITEM-BBB", "ITEM-AAA", "ITEM-BBB"])
        self.assertTrue(pd.isna(out.loc[4, "item_no"]))

    def test_proseware_units_become_packs(self):
        self.assertEqual(self.build([dict()]).loc[0, "quantity"], 3.0)

    def test_rows_that_are_no_sale_are_left_out(self):
        out = self.build([dict(product_code=None, product_name="Credit slip"), dict(tax_no=1000000999),
                          dict(distributor="Adatum", product_name="Credit note 1"), dict(excluded_reason="total"), dict(blocking=True),
                          dict()])
        self.assertEqual(sorted(out.index), [0, 6])

    def test_retailer_number(self):
        out = self.build([dict(tax_no=1000000007, client_code="0012"), dict(tax_no=None, client_code="12"), dict(tax_no=None, client_code=None)])
        self.assertEqual(out.loc[[1, 2], "tax_no"].tolist(), [1000000007, 1000000007])
        self.assertTrue(pd.isna(out.loc[3, "tax_no"]))

    def test_a_number_of_another_length_is_no_retailer_number(self):
        out = self.build([dict(tax_no=1, client_code="12"), dict(tax_no=1, client_code="13"), dict(tax_no=1000000007, client_code="13")])
        self.assertTrue(pd.isna(out.loc[1, "tax_no"]))
        self.assertEqual(out.loc[[2, 3], "tax_no"].tolist(), [1000000007, 1000000007])

    def test_tailspin_takes_the_number_of_buyer_and_town(self):
        tailspin = dict(distributor="Tailspin", product_code="104", tax_no=None, place_id=1)
        out = self.build([dict(tailspin, client_name="Buyer 1"), dict(tailspin, client_name="Buyer 2"), dict(tailspin, client_name="Buyer 1", place_id=2)],
                         buyers=[("Buyer 1", 1, 41), ("Buyer 2", 1, 42), ("Buyer 2", 1, 43)])
        self.assertEqual(out.loc[1, "tax_no"], 41)
        self.assertTrue(out.loc[[2, 3], "tax_no"].isna().all())

    def test_a_row_without_a_town_takes_the_usual_place(self):
        out = self.build([dict(place_id=2), dict(place_id=2), dict(place_id=1), dict(place_id=None)])
        self.assertEqual(out.loc[[1, 3, 4], "place_id"].tolist(), [2, 1, 2])

    def test_price_of_the_latest_invoice_before_the_sale(self):
        out = self.build([dict(date=DAY(2030, 1, 5)), dict(date=DAY(2030, 2, 10)), dict(date=DAY(2030, 2, 11)), dict(date=None)])
        self.assertEqual(out.loc[[1, 2, 3, 4], "unit_price"].tolist(), [3.0, 3.0, 4.0, 4.0])
        self.assertEqual(out.loc[3, "value"], 8.0)

    def test_price_without_vat_and_card_price(self):
        self.assertAlmostEqual(self.build([dict()], with_vat=1).loc[1, "unit_price"], 4.0 / 1.1)
        self.assertEqual(self.build([dict()]).loc[0, "unit_price"], 5.0)
        self.assertEqual(self.build([dict()], customer="C4").loc[1, "unit_price"], 9.0)

    def test_tailspin_takes_the_price_of_litware(self):
        self.assertEqual(self.build([dict(distributor="Tailspin", product_code="104")]).loc[1, "unit_price"], 4.0)

    def test_a_correction_cancels_a_price_and_a_return_does_not(self):
        self.assertEqual(self.build([dict()], memos=[("M1", "SALE", "I2")]).loc[1, "unit_price"], 3.0)
        self.assertEqual(self.build([dict()], memos=[("M1", "RETURN", "I2")]).loc[1, "unit_price"], 4.0)

    def test_price_of_a_wholesale_erp_invoice(self):
        self.assertAlmostEqual(self.build([dict()], wholesale_erp=[(DAY(2030, 2, 20), 11.0)]).loc[1, "unit_price"], 10.0)


class StockAndPlan(unittest.TestCase):
    no_sales = empty(distributor=object, product_code=object, product_name=object, excluded_reason=object, blocking=bool)
    count = dict(distributor="Tailspin", count_date=DAY(2030, 5, 31), product_code=None, packs=2.0, lot=None, expiry_date=None, file_name="f",
                 excluded_reason=None, blocking=False)
    sale = dict(distributor="Tailspin", product_code="104", excluded_reason=None, blocking=False)

    def test_a_count_without_codes_takes_the_code_of_the_sell_out(self):
        counts = frame([dict(product_name="Product  a", row_number=1), dict(product_name="Product C", row_number=2),
                        dict(product_name="Product D", row_number=3), dict(product_name="Product E", row_number=4)], **self.count)
        sales = frame([dict(product_name="Product A"), dict(product_name="PRODUCT A", product_code="0104"),
                       dict(product_name="Product C"), dict(product_name="Product C", product_code="105"),
                       dict(product_name="Product D", distributor="Adatum"), dict(product_name="Product E", excluded_reason="total")],
                      **self.sale)
        out = RULES["build_stock"](counts, ITEMS, sales)
        self.assertEqual(out["item_no"].astype(object).where(out["item_no"].notna(), None).tolist(), ["ITEM-AAA", None, None, None])
        self.assertEqual(out.loc[0, "value"], 18.0)

    def test_a_name_with_two_codes_in_the_stock_takes_none_from_the_sell_out(self):
        counts = frame([dict(product_code="104", row_number=1), dict(product_code="105", row_number=2), dict(row_number=3)],
                       **{**self.count, "product_name": "Product A"})
        out = RULES["build_stock"](counts, ITEMS, frame([dict(product_name="Product A")], **self.sale))
        self.assertEqual(out.loc[0, "item_no"], "ITEM-AAA")
        self.assertTrue(pd.isna(out.loc[2, "item_no"]))

    def test_a_count_in_the_first_week_stands_for_the_month_before(self):
        out = RULES["build_stock"](frame([dict(count_date=DAY(2030, 5, 7), row_number=1), dict(count_date=DAY(2030, 5, 8), row_number=2),
                                          dict(count_date=DAY(2030, 5, 31), product_code=None, row_number=3)],
                                         distributor="Litware", product_code="101", product_name="Product A", packs=2.0, lot="L", expiry_date=None,
                                         file_name="f", excluded_reason=None, blocking=False), ITEMS, self.no_sales)
        self.assertEqual(out["month_end"].tolist(), [DAY(2030, 4, 30), DAY(2030, 5, 31), DAY(2030, 5, 31)])
        self.assertEqual(out["value"].tolist(), [18.0] * 3)

    def test_store_stock_at_every_month_end_and_today(self):
        ledger = frame([dict(posting_date=DAY(2030, 3, 5), quantity=10), dict(posting_date=DAY(2030, 5, 5), quantity=-4),
                        dict(posting_date=DAY(2030, 6, 1), quantity=1), dict(posting_date=DAY(2030, 6, 1), quantity=9, location_code="RAW")],
                       item_no="ITEM-AAA", location_code="S1")
        out = RULES["build_store_stock"](ledger, ITEMS, TODAY)
        self.assertEqual(list(zip(out["stock_date"], out["is_current"], out["quantity"])),
                         [(DAY(2030, 3, 31), False, 10.0), (DAY(2030, 4, 30), False, 10.0), (DAY(2030, 5, 31), False, 6.0), (TODAY, True, 7.0)])

    def test_the_open_lots_add_up_to_the_stock_of_today(self):
        ledger = frame([dict(quantity=10, remaining_quantity=4), dict(quantity=-6, open=0), dict(quantity=3, remaining_quantity=3),
                        dict(quantity=5, remaining_quantity=5, lot="", expiry_date=DAY(1753, 1, 1)),
                        dict(quantity=2, remaining_quantity=2, item_no="ITEM-BBB", lot="M", expiry_date=DAY(2029, 1, 31)),
                        dict(quantity=9, remaining_quantity=9, location_code="RAW")],
                       item_no="ITEM-AAA", location_code="S1", posting_date=DAY(2030, 3, 5), lot="L", expiry_date=DAY(2031, 1, 31),
                       remaining_quantity=0, open=1)
        lots = RULES["build_store_stock_lot"](ledger, ITEMS, TODAY)
        lots = lots.astype(object).where(lots.notna(), None)
        self.assertEqual(list(zip(lots["item_no"], lots["lot"], lots["expiry_date"], lots["quantity"], lots["unit_price"], lots["stock_value"],
                                  lots["expiry_band_no"])),
                         [("ITEM-AAA", "L", DAY(2031, 1, 31), 7.0, 9.0, 63.0, 3), ("ITEM-AAA", None, None, 5.0, 9.0, 45.0, 5),
                          ("ITEM-BBB", "M", DAY(2029, 1, 31), 2.0, 5.0, 10.0, 1)])
        pa.Table.from_pandas(RULES["build_store_stock_lot"](ledger, ITEMS, TODAY), schema=RULES["STORE_STOCK_LOT_SCHEMA"], preserve_index=False)
        stock = RULES["build_store_stock"](ledger, ITEMS, TODAY)
        lots = RULES["build_store_stock_lot"](ledger, ITEMS, TODAY)
        self.assertEqual(len(RULES["store_stock_lot_gaps"](stock, lots)), 0)
        self.assertEqual(RULES["store_stock_lot_gaps"](stock, lots.iloc[1:]).to_dict(), {("ITEM-AAA", "S1"): -7.0})
        self.assertEqual(RULES["store_stock_lot_gaps"](stock, lots[lots["item_no"] != "ITEM-BBB"]).to_dict(), {("ITEM-BBB", "S1"): -2.0})

    def test_every_lot_falls_in_one_expiry_group(self):
        days = [DAY(2030, 6, 14), TODAY, DAY(2030, 12, 15), DAY(2030, 12, 16), DAY(2031, 6, 15), DAY(2031, 6, 16), None]
        band = rules(EXPIRY_BAND_MONTHS=[(2, 6), (3, 12)])["expiry_band_no"]
        self.assertEqual([band(d, TODAY) for d in days], [1, 2, 2, 3, 3, 4, 5])
        # Six months after 31 August is the last day of February
        self.assertEqual([band(d, DAY(2030, 8, 31)) for d in (DAY(2031, 2, 28), DAY(2031, 3, 1))], [2, 3])

    def test_a_write_off_of_lots_passes_the_row_check(self):
        self.assertEqual(RULES["row_check"]({"store_stock_lot": 5}, {"store_stock_lot": 10}), [])
        self.assertEqual(len(RULES["row_check"]({"store_stock_lot": 0}, {"store_stock_lot": 10})), 1)

    def test_the_days_of_the_plan_add_up_to_the_plan(self):
        plan = RULES["build_plan"](frame([dict(distributor="Litware", month=1, row_number=1), dict(month=13, row_number=2),
                                          dict(month=2, fieldrep_plan_quantity=1.0, item_no="ITEM-BBB", row_number=3)],
                                         distributor="Adatum", item_no="ITEM-AAA", place_id=1, plan_quantity=10.0, plan_value=20.0,
                                         fieldrep_plan_quantity=0.0, fieldrep_plan_value=0.0, file_name="f", excluded_reason=None, blocking=False))
        self.assertEqual(plan["distributor"].tolist(), ["Litware", "Adatum", "Adatum"])
        self.assertEqual(plan["date"].tolist(), [DAY(2030, 1, 1), None, DAY(2030, 2, 1)])
        self.assertEqual(plan["fieldrep_sku"].tolist(), [False, False, True])
        twins = RULES["build_plan"](frame([dict(item_no="ITEM-ALT", fieldrep_plan_value=1.0, row_number=1), dict(item_no="ITEM-AAA", row_number=2)],
                                          distributor="Adatum", month=1, place_id=1, plan_quantity=1.0, plan_value=1.0, fieldrep_plan_quantity=0.0,
                                          fieldrep_plan_value=0.0, file_name="f", excluded_reason=None, blocking=False))
        self.assertEqual(twins["fieldrep_sku"].tolist(), [True, True])
        weights = RULES["plan_day_weights"](2030, RULES["PLAN_CLOSING_DAYS"])
        days = RULES["build_plan_day"](plan, weights)
        self.assertEqual(len(RULES["plan_day_gaps"](plan, days)), 0)
        self.assertAlmostEqual(days["plan_value"].sum(), 40.0)
        self.assertTrue(all(d.weekday() < 5 and d != DAY(2030, 1, 1) for d in days["date"]))
        self.assertEqual(len(RULES["plan_day_gaps"](plan, days.iloc[1:])), 1)


class SalesAndReceivables(unittest.TestCase):
    ledger = pd.DataFrame({
        "entry_no": [1, 2, 3, 4], "customer_no": "C1", "document_no": ["I1", "I2", "P1", "M1"],
        "posting_date": [DAY(2030, 1, 10), DAY(2030, 6, 1), DAY(2030, 6, 5), DAY(2030, 6, 6)], "document_type": [2, 2, 1, 3],
        "external_document_no": None, "bal_account_type": [0, 0, 3, 0], "reversed": 0})
    detailed = pd.DataFrame({
        "cust_ledger_entry_no": [1, 2, 3, 4], "customer_no": "C1", "entry_type": 1, "amount_lcy": [100.0, 50.0, -70.0, -10.0],
        "credit_amount_lcy": [0.0, 0.0, 70.0, 10.0], "posting_date": [DAY(2030, 1, 10), DAY(2030, 6, 1), DAY(2030, 6, 5), DAY(2030, 6, 6)]})

    def test_sell_in_signs_vat_and_cost(self):
        lines = frame([dict(document_no="I1")], line_no=1, posting_date=DAY(2030, 1, 1), sell_to_customer_no="C1", type=2, no="ITEM-AAA",
                      quantity=2.0, unit_price=110.0, amount=190.0, vat_percent=10.0)
        headers = frame([dict(document_no="I1")], type="S", prices_including_vat=1)
        cost = frame([dict(document_type=2, cost_amount_actual=-50.0), dict(document_type=4, document_no="M1", cost_amount_actual=50.0)],
                     document_no="I1", document_line_no=1, item_ledger_entry_type=1)
        out = RULES["build_sell_in"](lines, headers, lines.assign(document_no="M1"), headers.assign(document_no="M1"), cost)
        values = out.set_index("document_type")[["quantity", "list_amount", "list_amount_with_vat", "net_amount", "cost_amount"]].round(6)
        self.assertEqual(values.loc["Invoice"].tolist(), [2.0, 200.0, 220.0, 190.0, 50.0])
        self.assertEqual(values.loc["Credit memo"].tolist(), [-2.0, -200.0, -220.0, -190.0, -50.0])
        self.assertEqual(set(out["distributor"]), {"Fabrikam"})

    def test_payments_and_credits_settle_the_oldest_invoice_first(self):
        out = RULES["build_balance"](self.detailed, self.ledger, TODAY)
        now = out[out["is_current"]].iloc[0]
        self.assertEqual([now["balance"], now["balance_0_30_days"], now["balance_over_90_days"]], [70.0, 50.0, 20.0])
        self.assertEqual(out["balance_date"].tolist(), [DAY(2030, m, d) for m, d in ((1, 31), (2, 28), (3, 31), (4, 30), (5, 31), (6, 15))])

    def test_the_movements_explain_the_balances(self):
        balance = RULES["build_balance"](self.detailed, self.ledger, TODAY)
        moves = RULES["build_receivable_movement"](self.ledger, self.detailed)
        self.assertEqual(moves["kind"].tolist(), ["Invoice", "Invoice", "Payment", "Credit memo"])
        self.assertEqual(len(RULES["roll_forward_gaps"](balance, moves)), 0)
        self.assertEqual(len(RULES["roll_forward_gaps"](balance, moves.iloc[:-1])), 1)

    def test_a_payment_is_a_receipt_against_a_bank_account_not_reversed(self):
        self.assertEqual(RULES["build_payment"](self.ledger, self.detailed)["amount"].tolist(), [70.0])
        self.assertEqual(len(RULES["build_payment"](self.ledger.assign(reversed=1), self.detailed)), 0)

    def test_credit_month(self):
        month = RULES["credit_month"]
        self.assertEqual(month("Bonus December", DAY(2030, 1, 5)), DAY(2029, 12, 1))
        self.assertEqual(month("Bonus March 2028", DAY(2030, 5, 5)), DAY(2028, 3, 1))
        self.assertEqual(month("Bonus", DAY(2030, 5, 5)), DAY(2030, 5, 1))

    def test_credit_note_lines(self):
        lines = frame([dict(document_no="N1", type=1, no="4000", description="Bonus May"), dict(document_no="N1", line_no=2, no="ITEM-AAA", description="Expired"),
                       dict(document_no="N2", description="x"), dict(document_no="N3", description="x")],
                      line_no=1, posting_date=DAY(2030, 6, 1), sell_to_customer_no="C1", type=2, no="ITEM-AAA", quantity=1.0, unit_price=1.0,
                      amount=5.0, vat_percent=10.0)
        headers = frame([dict(document_no="N1"), dict(document_no="N2", type="RETURN"), dict(document_no="N3")], type="SALE", prices_including_vat=0)
        out = RULES["build_credit_note"](lines, headers, self.ledger.assign(external_document_no="N3"))
        self.assertEqual(out["document_no"].tolist(), ["N1", "N1"])
        self.assertEqual(out["commercial_credit"].tolist(), [True, False])
        self.assertEqual(out["expired_product"].tolist(), [False, True])
        self.assertEqual(out["credit_month"].tolist(), [DAY(2030, 5, 1), DAY(2030, 6, 1)])


class Dimensions(unittest.TestCase):
    def test_item(self):
        card = frame([dict(item_no="ITEM-AAA", unit_price=9.0), dict(item_no="ITEM-BBB", unit_price=0.0, product_family="Other")], description="d",
                     product_family=" generic a ", inventory_posting_group="FG", vat_prod_posting_group="V10", unit_cost=3.0, profit_percent=50.0)
        vat = pd.DataFrame({"vat_bus_posting_group": ["DOMESTIC", "X"], "vat_prod_posting_group": "V10", "vat_percent": [10.0, 20.0]})
        out = RULES["build_item"](card, vat).set_index("item_no")
        self.assertEqual(out.loc["ITEM-AAA", ["agent_group", "fieldrep_group", "vat_percent", "market_family", "card_profit_rate"]].tolist(),
                         ["Group A", "Group M", 10.0, "Family A", 0.5])
        self.assertEqual(out.loc["ITEM-BBB", "agent_group"], RULES["OTHER_GROUP"])
        self.assertTrue(out.loc["ITEM-BBB", ["card_unit_price", "card_profit_rate"]].isna().all())

    def test_market_family_is_the_listed_name_or_the_product_family(self):
        card = frame([dict(item_no="ITEM-AAA", product_family=" generic a "), dict(item_no="ITEM-BBB", product_family=" Other "),
                      dict(item_no="FGCCC", product_family=None), dict(item_no="FGDDD", product_family=" ")], description="d",
                     inventory_posting_group="FG", vat_prod_posting_group="V10", unit_price=1.0, unit_cost=1.0, profit_percent=0.0)
        vat = pd.DataFrame({"vat_bus_posting_group": ["DOMESTIC"], "vat_prod_posting_group": "V10", "vat_percent": [10.0]})
        out = RULES["build_item"](card, vat).set_index("item_no")["market_family"]
        self.assertEqual(out[["ITEM-AAA", "ITEM-BBB"]].tolist(), ["Family A", "Other"])
        self.assertTrue(out[["FGCCC", "FGDDD"]].isna().all())

    def test_a_sold_item_with_an_unlisted_product_family_is_reported(self):
        item = pd.DataFrame({"item_no": ["ITEM-AAA", "ITEM-BBB", "FGCCC", "FGDDD"], "product_family": [" generic a ", " Other ", "Not sold", None]})
        sold = pd.DataFrame({"item_no": ["ITEM-AAA", "ITEM-BBB", "ITEM-BBB", "FGDDD"]})
        self.assertEqual(RULES["unlisted_families"](item, sold), ["Other"])

    def test_distributor_and_customer(self):
        out = RULES["build_distributor"]().set_index("distributor")
        self.assertEqual(out.loc[["Tailspin", "Adatum"], "supply_group"].tolist(), ["Litware", "Adatum"])
        out = RULES["build_customer"](frame([dict(customer_no="C1"), dict(customer_no="C9")], name="n", city="c", customer_posting_group="G"))
        self.assertEqual(out["customer_type"].tolist(), ["G", "AFFILIATE"])
        self.assertEqual(out["distributor"].tolist()[0], "Fabrikam")

    def test_retailer_is_the_lowest_partner_of_a_number(self):
        partners = frame([dict(id=2, tax_number="50"), dict(id=1, tax_number=" 50 "), dict(id=3, tax_number="5A"),
                          dict(id=4, tax_number="60", partner_type_id=2)], description="n", partner_type_id=1)
        types = pd.DataFrame({"id": [1, 2], "description": ["Retailer", sorted(RULES["NOT_RETAILER_TYPES"])[0]]})
        out = RULES["build_retailer"](partners, types)
        self.assertEqual(out[["tax_no", "partner_id"]].values.tolist(), [[50, 1]])

    def test_place(self):
        out = RULES["build_place"](pd.DataFrame({"id": [1, 2], "description": ["Town ", "Old name"]}))
        self.assertEqual(out["place"].tolist(), ["Town", "New name"])
        self.assertEqual(out["agent"].tolist(), ["Agent 1", None])

    def test_date_holds_every_day_of_the_years_once(self):
        out = RULES["build_date"](2029, 2031)
        self.assertEqual(list(out.columns), RULES["DATE_SCHEMA"].names)
        self.assertEqual(out["date"].tolist(), [DAY(2029, 1, 1) + dt.timedelta(days=i) for i in range(3 * 365)])
        self.assertFalse(out.isna().any().any())
        pa.Table.from_pandas(out, schema=RULES["DATE_SCHEMA"], preserve_index=False)

    def test_date_counts_the_weeks_from_monday(self):
        out = RULES["build_date"](2029, 2030).set_index("date")
        # 1 January 2030 is a Tuesday: week 1 ends on Sunday 6 January, and the week starts in the year before
        self.assertEqual([out.at[DAY(2030, 1, d), "week"] for d in (1, 6, 7)], [1, 1, 2])
        self.assertEqual(out.at[DAY(2030, 1, 1), "week_start"], DAY(2029, 12, 31))
        # 1 June 2030 is a Saturday: the first Monday opens week 2 of the month
        self.assertEqual([out.at[DAY(2030, 6, d), "week_month"] for d in (1, 2, 3)], [1, 1, 2])
        self.assertEqual(out.loc[DAY(2030, 6, 1), ["day", "day_initial", "day_week", "month_year", "year_month_key"]].tolist(),
                         ["Sat", "Sa", 6, "06/2030", 203006])

    def test_date_counts_monday_to_friday_as_working_days(self):
        out = RULES["build_date"](2029, 2030).set_index("date")
        self.assertEqual([out.at[DAY(2030, 6, d), "working_day"] for d in (1, 2, 3)], [0, 0, 1])
        self.assertEqual([out.at[DAY(2030, 6, d), "month_working_day"] for d in (2, 3, 30)], [0, 1, 20])
        self.assertEqual(out.at[DAY(2030, 6, 1), "working_days"], 261)
        self.assertEqual(out.at[DAY(2030, 12, 31), "working_day_index"] - out.at[DAY(2029, 12, 31), "working_day_index"], 261)


class Load(unittest.TestCase):
    def test_a_second_item_number_becomes_the_main_number(self):
        facts = pd.DataFrame({"item_no": ["ITEM-ALT", "ITEM-BBB", None], "quantity": [1.0, 2.0, 3.0]})
        out = RULES["under_main_item"](facts)
        self.assertEqual(out["item_no"].tolist()[:2], ["ITEM-AAA", "ITEM-BBB"])
        self.assertTrue(pd.isna(out["item_no"].iloc[2]))
        self.assertEqual(out["quantity"].tolist(), [1.0, 2.0, 3.0])

    def test_a_line_of_a_representative_holds_the_place(self):
        plan = pd.DataFrame({"item_no": ["ITEM-AAA", "ITEM-BBB"], "fieldrep_sku": [True, False]})
        place = pd.DataFrame({"place_id": [1, 2], "fieldrep": ["Rep 1", None]})
        lines = pd.DataFrame({"item_no": ["ITEM-AAA", "ITEM-AAA", "ITEM-BBB", "ITEM-AAA", None],
                              "place_id": pd.array([1, 2, 1, None, 1], dtype="Int64")})
        out = RULES["with_fieldrep_place"](lines, plan, place)
        self.assertEqual(out["fieldrep_place_id"].fillna(0).tolist(), [1, 0, 0, 0, 0])

    def test_orphan_counts(self):
        facts = {"sales": (pd.DataFrame({"item_no": ["ITEM-AAA", "NEW", None]}), {"item_no": "item"})}
        self.assertEqual(RULES["orphan_counts"](facts, {"item": (ITEMS, "item_no")}), {"sales.item_no": 1})

    def test_row_check(self):
        check = RULES["row_check"]
        self.assertEqual(check({"a": 90, "new": 1, "security": 1}, {"a": 100, "new": None, "security": 9}), [])
        self.assertEqual(len(check({"a": 89, "b": 0, "security": 0}, {"a": 100, "b": 5, "security": 9})), 3)

    def test_month_check(self):
        rows, check = RULES["month_rows"], RULES["month_check"]
        frame = pd.DataFrame([(name, DAY(2030, month, 1 + n % 28)) for name, count in (("Adatum", 95), ("Tailspin", 10))
                              for month in (1, 2) for n in range(count)] + [("Tailspin", DAY(2029, 5, 1)), ("Tailspin", None)],
                             columns=["distributor", "date"])

        def problems(new, columns=("distributor",)):
            return check({"sell_out": rows(new, list(columns), "date")}, {"sell_out": rows(frame, list(columns), "date")})
        month = (frame["distributor"] == "Tailspin") & (frame["date"] >= DAY(2030, 2, 1))
        lost = frame[~month]
        self.assertEqual(RULES["row_check"]({"sell_out": len(lost)}, {"sell_out": len(frame)}), [])  # the whole table sees no loss
        self.assertEqual(problems(lost), ["sell_out Tailspin 2030-02: 0 rows, current gold has 10"])
        self.assertEqual(problems(frame), [])
        self.assertEqual(problems(frame.drop(frame[month].index[:1])), [])  # nine rows of ten: the share holds
        self.assertEqual(len(problems(frame.drop(frame[month].index[:2]))), 1)
        self.assertEqual(problems(frame[frame["date"] != DAY(2029, 5, 1)]), [])  # one row is a day written by mistake
        self.assertEqual(problems(lost, ()), [])  # without the distributor, 95 of 105 rows hold the share
        self.assertEqual(problems(frame[frame["date"] < DAY(2030, 2, 1)], ()), ["sell_out 2030-02: 0 rows, current gold has 105"])
        self.assertEqual(check({"sell_out": rows(frame, ["distributor"], "date")}, {"sell_out": {}}), [])  # no gold table yet

    def test_the_check_columns_exist_in_the_gold_tables(self):
        schemas = {"sell_out": RULES["SCHEMA"], "stock": RULES["STOCK_SCHEMA"], "sell_in": RULES["SELL_IN_SCHEMA"]}
        self.assertEqual(set(RULES["MONTH_CHECK"]), set(schemas))
        for name, (columns, day) in RULES["MONTH_CHECK"].items():
            self.assertLessEqual({*columns, day}, set(schemas[name].names))

    def test_a_gold_table_that_does_not_answer_stops_the_run(self):
        class Missing(Exception):
            pass

        def readers(error):
            def table(*args, **kwargs):
                raise error
            names = {**RULES, "DeltaTable": table, "TableNotFoundError": Missing, "ONELAKE": "", "GOLD_ID": "", "storage_options": dict}
            nodes = [n for n in ast.parse(NOTEBOOK.read_text(encoding="utf-8")).body
                     if isinstance(n, ast.FunctionDef) and n.name in ("gold_rows", "gold_months")]
            exec(compile(ast.Module(nodes, []), str(NOTEBOOK), "exec"), names)
            return names["gold_rows"], names["gold_months"]
        rows, months = readers(Missing())
        self.assertIsNone(rows("sell_out"))
        self.assertEqual(months("sell_out"), {})
        for read in readers(OSError("no answer")):
            with self.assertRaises(OSError):
                read("sell_out")

    def test_wait_for_the_refresh(self):
        def wait(*states):
            states, clock = list(states), iter(range(0, 10_000, 300))
            history = lambda: {"value": [{"requestId": "r", "status": states.pop(0) if len(states) > 1 else states[0]}]}
            return RULES["wait_for_refresh"](history, "r", "", lambda seconds: None, lambda: next(clock))["status"]
        self.assertEqual(wait("Unknown", "Completed"), "Completed")
        for state in ("Failed", "Disabled", "Unknown"):
            with self.assertRaises(RuntimeError):
                wait(state)


class Lists(unittest.TestCase):
    """The lists of the Notebook as the lists stand in the cell MAPPINGS."""

    @classmethod
    def setUpClass(cls):
        cls.lists = {}
        for part in CODE:
            exec(part, cls.lists)

    def test_the_closing_days_belong_to_the_plan_year(self):
        self.assertEqual({d.year for d in self.lists["PLAN_CLOSING_DAYS"]}, {self.lists["PLAN_YEAR"]})

    def test_a_main_number_is_no_second_number(self):
        twins = self.lists["TWIN_ITEM_CODE"]
        self.assertFalse(set(twins) & set(twins.values()))

    def test_every_item_place_and_distributor_stands_once(self):
        for name in ("ITEM_CODE", "PRODUCT_GROUP", "TERRITORY", "DISTRIBUTORS"):
            keys = [row[0] for row in self.lists[name]]
            self.assertEqual(len(keys), len(set(keys)), name)

    def test_every_credit_note_has_a_kind(self):
        self.assertTrue(self.lists["credit_kind"]("no word of the list"))


class DataErrors(unittest.TestCase):
    NOW, LATER = (dt.datetime(2030, 6, d, tzinfo=dt.timezone.utc) for d in (15, 16))
    sale = dict(distributor="Adatum", date=DAY(2030, 5, 5), item_no="ITEM-AAA", product_code="103", product_name="Product A", quantity=2.0,
                tax_no=1000000005, client_code=None, client_name="Client", place_id=1, document_no="D", file_name="f", excluded_reason=None,
                blocking=False)
    retailers = pd.DataFrame({"tax_no": [1000000005]})
    space = rules(MISSING_RETAILER_FROM=DAY(2030, 1, 1), ONE_DAY_MONTH_ROWS=3, USUAL_ITEM_ROWS=3, USUAL_ITEM_SHARE=0.75)

    def sales(self, *rows):
        return frame([dict(r, row_number=n) for n, r in enumerate(rows, start=1)], **self.sale)

    def retailer(self, rows, cells=(), corrections=()):
        s = self.sales(*rows)
        s["tax_no"] = s["tax_no"].astype("Int64")
        return self.space["retailer_errors"](
            s.drop(columns="client_code"), s, self.retailers,
            pd.DataFrame([("Adatum", "f", n, v) for n, v in cells], columns=["distributor", "file_name", "row_number", "value"]),
            pd.DataFrame([(w, c, None, False) for w, c in corrections], columns=["wrong_tax_no", "correct_tax_no", "excluded_reason", "blocking"]))

    def product(self, rows, counts=()):
        stock = frame([dict(r, row_number=n) for n, r in enumerate(counts, start=1)], distributor="Tailspin", count_date=DAY(2030, 5, 31),
                      item_no=None, product_code=None, file_name="s") if counts else \
            empty(distributor=object, count_date=object, item_no=object, product_code=object, product_name=object, packs=float,
                  file_name=object, row_number=int)
        return self.space["product_errors"](self.sales(*rows), stock)

    def test_a_closed_month_on_one_day_is_one_error(self):
        found = self.space["file_errors"](self.sales({}, {}, {}, *[dict(date=DAY(2030, 6, 3))] * 3, dict(date=DAY(2030, 4, 1)),
                                                     *[dict(date=DAY(2030, 3, d)) for d in (1, 2, 3)]), TODAY)
        self.assertEqual([(e["error_type_id"], e["first_date"], e["rows"], e["packs"]) for e in found], [(1, DAY(2030, 5, 5), 3, 6.0)])

    def test_a_calculated_line_has_a_part_of_a_pack_and_no_code_no_document_and_no_number(self):
        bare = dict(quantity=1.5, product_code=None, document_no=None, tax_no=None)
        found = self.space["file_errors"](self.sales(bare, dict(bare, quantity=2.0), dict(bare, product_code="1"), dict(bare, document_no="D"),
                                                     dict(bare, tax_no=1), dict(bare, excluded_reason="total")), TODAY)
        self.assertEqual([(e["error_type_id"], e["rows"], e["row_number"]) for e in found if e["error_type_id"] != 1], [(2, 1, 1)])

    def test_a_code_of_another_item_than_the_name(self):
        found = self.product([{}, {}, {}, dict(item_no="ITEM-BBB", product_code="900"), dict(product_name="Product B"),
                              dict(product_name="Product B", item_no="ITEM-BBB")])
        self.assertEqual([(e["error_type_id"], e["row_number"], e["product_code"]) for e in found], [(3, 4, "900")])

    def test_an_unknown_product_is_one_error_and_a_count_of_zero_is_none(self):
        found = self.product([{}], [dict(product_name="X", packs=4.0), dict(product_name="x", packs=1.0), dict(product_name="Y", packs=0.0)])
        self.assertEqual([(e["error_type_id"], e["product_name"], e["rows"], e["packs"]) for e in found], [(7, "x", 2, 5.0)])

    def test_the_packs_of_an_unknown_product_are_the_sales_and_the_latest_count(self):
        sold = dict(distributor="Tailspin", item_no=None, product_code=None, product_name="X", quantity=3.0)
        found = self.product([sold, sold], [dict(product_name="X", packs=200.0, count_date=DAY(2030, m, 28)) for m in (3, 5, 4)])
        self.assertEqual([(e["error_type_id"], e["rows"], e["packs"]) for e in found], [(7, 5, 206.0)])

    def test_a_wrong_number_that_the_list_corrects(self):
        found = self.retailer([{}, {}, {}], cells=[(1, "77"), (2, "77.0"), (3, "1000000005")], corrections=[(77, 1000000005)])
        self.assertEqual([(e["error_type_id"], e["tax_no"], e["correct_tax_no"], e["rows"]) for e in found], [(4, 77, 1000000005, 2)])

    def test_a_missing_retailer_is_one_error_for_each_number(self):
        found = self.retailer([{}, dict(tax_no=1000000009), dict(tax_no=1000000009, distributor="Litware", client_code="12", client_name=None),
                               dict(tax_no=1000000008, date=DAY(2029, 12, 31))])
        self.assertEqual([(e["error_type_id"], e["tax_no"], e["rows"], e["client_code"], e["client_name"]) for e in found],
                         [(5, 1000000009, 2, "12", "Client")])

    def test_a_retailer_without_a_number_is_one_error_for_each_name_and_town(self):
        found = self.retailer([dict(tax_no=None, client_name="Buyer  1"), dict(tax_no=None, client_name="buyer 1"),
                               dict(tax_no=None, client_name="Buyer 1", place_id=2), dict(tax_no=None, client_name="Buyer 1", place_id=None),
                               dict(tax_no=None, client_name=None)])
        self.assertEqual(sorted((e["error_type_id"], e["place_id"] or 0, e["rows"]) for e in found), [(6, 0, 1), (6, 1, 2), (6, 2, 1)])

    def test_an_error_stays_open_is_resolved_and_opens_again(self):
        track = self.space["track_errors"]
        found = self.product([{}], [dict(product_name="X", packs=4.0)])
        first = track(found, [], self.NOW)
        moved = track([dict(found[0], file_name="other", row_number=99)], first, self.LATER)
        self.assertEqual((moved[0]["status"], moved[0]["first_seen"], moved[0]["last_seen"]), ("open", self.NOW, self.LATER))
        gone = track([], first, self.LATER)
        self.assertEqual((gone[0]["status"], gone[0]["first_seen"], gone[0]["resolved_at"]), ("resolved", self.NOW, self.LATER))
        self.assertEqual(track([], gone, self.LATER + dt.timedelta(days=1)), gone)
        back = track(found, gone, self.LATER)
        self.assertEqual((len(back), back[0]["status"], back[0]["first_seen"]), (1, "open", self.LATER))

    def test_every_kind_of_error_fits_the_table_and_has_its_type(self):
        bare = dict(quantity=1.5, product_code=None, document_no=None, tax_no=None)
        found = (self.space["file_errors"](self.sales({}, {}, {}, dict(bare, date=DAY(2030, 4, 1))), TODAY)
                 + self.product([{}, {}, {}, dict(item_no="ITEM-BBB")], [dict(product_name="X", packs=4.0)])
                 + self.retailer([{}, dict(tax_no=1000000009), dict(tax_no=None)], cells=[(1, "77")], corrections=[(77, 1000000005)]))
        rows = self.space["track_errors"](found, [], self.NOW)
        schema = self.space["DATA_ERROR_SCHEMA"]
        table = pa.Table.from_pylist([{f: r.get(f) for f in schema.names} for r in rows], schema=schema)
        self.assertEqual(sorted(table["error_type_id"].to_pylist()), [t[0] for t in self.space["ERROR_TYPE"]])
        self.assertEqual(len(set(table["error_id"].to_pylist())), 7)
        self.assertEqual([t[0] for t in self.space["ERROR_TYPE"]], list(range(1, len(self.space["ERROR_TYPE"]) + 1)))
        self.assertFalse(set().union(*rows) - set(schema.names))


if __name__ == "__main__":
    unittest.main()
