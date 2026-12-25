# Fabric notebook source

# METADATA ********************

# META {
# META   "kernel_info": {
# META     "name": "jupyter",
# META     "jupyter_kernel_name": "python3.11"
# META   },
# META   "dependencies": {}
# META }

# MARKDOWN ********************

# # notebook_gold_distributor
# Builds the gold tables of the distributors and of the market:
# - `dbo.payment`, `dbo.credit_note` and `dbo.balance`: Contoso's receivables, one row per customer receipt balanced against a bank
#   account, one row per line of an issued credit note with the month it pays for and its kind, and one row per customer at every
#   month end and today with the balance and the balance by the age of its open entries since their posting date, the customer's
#   unapplied payments and credits settling its oldest open entries first.
# - `dbo.receivable_movement`: one row per customer ledger entry with its amount, VAT included, and its kind (invoice, credit memo,
#   payment, refund, journal); the balance of each month end equals the previous month end plus the movements in between.
# - `dbo.sell_in`: Contoso's sell-in, one row per item line of a posted Business Central sales invoice (plus) or sales credit memo
#   (minus), with the list amounts, the posted net amount, the actual cost from the value entries and the distributor of the customer.
# - `dbo.sell_out`: the distributors' sell-out to retailers, one row per counted row of silver `sharepoint.sell_out`,
#   with the Contoso item, the quantity in packs, the corrected tax number of the retailer, the place and the value at Contoso's price;
#   `fieldrep_place_id` holds the place only on a line of a field representative.
# - `dbo.stock`: the distributors' stock counts, one row per counted row of silver `sharepoint.stock`, with the month end the count
#   stands for, the Contoso item and the value at the item card's price.
# - `dbo.plan`: Contoso's distribution plan, one row per counted row of silver `sharepoint.plan`, with the distributor, the date of
#   the month in the plan year, whether the item is a representatives' SKU and, in `fieldrep_place_id`, the place of a line of a field
#   representative: a line of a representatives' SKU in a place with a representative.
# - `dbo.plan_day`: the plan by working day: every row of `dbo.plan` with a date spread over the working days of its month by the day
#   weights of the cell MAPPINGS; the days of a row add up to the row, and the run writes nothing when they do not.
# - `dbo.promotion`: Contoso's promotions, one row per counted row of silver `sharepoint.promotion`.
# - `dbo.security`: the users of the report, one row per counted row of silver `sharepoint.security`, with the language, the scope and the privilege.
# - `dbo.customs_import`: the customs import records of the national market, one row per counted row of silver `sharepoint.customs_import`,
#   with the one name of the manufacturer from silver, the market family of the record and its main group.
# - `dbo.store_stock`: Contoso's stock in its finished-goods stores from silver `business_central.item_ledger_entry`, one row per Business Central
#   item number and store at every month end and today, with the role of the store and the item card's price and cost.
# - `dbo.store_stock_lot`: the same stock today by lot, from the open entries of silver `business_central.item_ledger_entry`, one row per Business
#   Central item number, store, lot and expiry date, expired lots included, with the value at the item card's price and the expiry group
#   on the day of the run; the lots of an item and store add up to its row of today in `dbo.store_stock`, and the run writes nothing
#   when they do not.
# - `dbo.date`: the calendar, one row per day from 1 January of CALENDAR_FIRST_YEAR to 31 December of the year after the run, with the
#   year, the quarter, the month, the week, the day and the working days, Monday to Friday.
# - The dimensions `dbo.item`, `dbo.distributor`, `dbo.customer`, `dbo.retailer` and `dbo.place`, one row per key, shared by the facts;
#   the run counts the fact rows whose key has no dimension row and adds no invented row.
# - `quality.error_type` and `quality.data_error`: the data errors that Contoso or a distributor corrects, one row per type and one row
#   per thing to correct, open until a load no longer finds the error.
# It reads the silver tables `sharepoint.sell_out`, `sharepoint.stock`, `sharepoint.plan`, `sharepoint.promotion`,
# `sharepoint.customs_import`, `sharepoint.security`, `sharepoint.tailspin_buyer`, `sharepoint.cell`, `sharepoint.tax_no_correction`, `business_central.item`, `business_central.vat_posting_setup`, `business_central.customer`, `business_central.item_ledger_entry`,
# `business_central.sales_invoice_line`, `business_central.sales_invoice_header`, `business_central.sales_cr_memo_line`, `business_central.sales_cr_memo_header`,
# `business_central.value_entry`, `business_central.cust_ledger_entry`, `business_central.detailed_cust_ledg_entry`, `wholesale_erp.goods_issue`, `wholesale_erp.goods_issue_line`, `wholesale_erp.partner`,
# `wholesale_erp.partner_type` and `wholesale_erp.place`, and overwrites the gold tables on every run.
# The mapping lists of Contoso (product codes and names, packs, distributors, market families,
# main groups, finished-goods stores, product groups, territory, related companies, credit-note accounts and kinds) and the
# single business values (credit-note words, partner types, month names, the expired-product word, codes and numbers, the day weights and the closing days of the plan, the first year of the calendar) are in the
# cell MAPPINGS; a change to them
# goes through a pull request.
# The rules are plain functions over the silver tables, so the same cell runs outside Fabric against the same data.
# The workspace and the Lakehouses come from the Variable library `variables`.
# Before any write, the run compares the rows of each new table with the current gold table and writes nothing when a table is
# empty or below MIN_ROW_SHARE of its current rows (a table in NO_SHARE_CHECK only when empty), or when a month of a table in MONTH_CHECK is below that share, and stops when a
# current gold table does not answer; the parameter skip_row_check lets a builder pass a confirmed drop once.


# PARAMETERS CELL ********************

# Set skip_row_check to True for one run only, when a builder has confirmed that a drop in rows is real.
skip_row_check = False

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

import bisect
import datetime as dt
import hashlib
import re
import time
import uuid

import pandas as pd
import pyarrow as pa
from deltalake import DeltaTable, write_deltalake
from deltalake.exceptions import TableNotFoundError

import notebookutils

STARTED = time.perf_counter()
variables = notebookutils.variableLibrary.getLibrary("variables")
WORKSPACE_ID = variables.workspace_id
SILVER_ID = variables.silver_lakehouse_id
GOLD_ID = variables.gold_lakehouse_id
ONELAKE = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com"
RUN_ID = str(uuid.uuid4())
RUN_TIME = dt.datetime.now(dt.timezone.utc)
LOAD_LOG = f"{ONELAKE}/{GOLD_ID}/Tables/dbo/load_log"
LOAD_LOG_SCHEMA = pa.schema([("run_id", pa.string()), ("run_time", pa.timestamp("us", tz="UTC")), ("status", pa.string())])


def storage_options():
    return {"bearer_token": notebookutils.credentials.getToken("storage"), "use_fabric_endpoint": "true"}


def log_load(status):
    """Append one row of this run to dbo.load_log of gold, which the release of the semantic model reads."""
    write_deltalake(LOAD_LOG, pa.Table.from_pylist([{"run_id": RUN_ID, "run_time": RUN_TIME, "status": status}],
                                                   schema=LOAD_LOG_SCHEMA),
                    mode="append", storage_options=storage_options())


def read(schema, table, columns):
    """A silver table as a DataFrame with the given columns."""
    path = f"{ONELAKE}/{SILVER_ID}/Tables/{schema}/{table}"
    return DeltaTable(path, storage_options=storage_options()).to_pyarrow_table(columns=columns).to_pandas()

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# MAPPINGS: Contoso's lists, owned by Contoso. A change here goes through a pull request.
# Every list holds a few invented example rows.

# The wholesale-ERP item id and each distributor's product code of a Contoso item; a blank code means the distributor uses the item's own number
# (item_no, wholesale_erp_item_id, litware_code, fabrikam_code, adatum_code, tailspin_code)
ITEM_CODE = [  # example rows
    ('ITEM-0001', '101', '900001', '700001', '500001', '3001'),
    ('ITEM-0002', '102', '900002', None, '500002', None),
    ('ITEM-0003', '103', None, None, None, None),
]

# Codes outside ITEM_CODE; name_contains: the row applies only when the product name holds that word (distributor, code, name_contains, item_no)
PRODUCT_CODE = [  # example rows
    ('Litware', '900019', None, 'ITEM-0001'),
    ('Fabrikam', '700050', 'bottle', 'ITEM-0002'),
    ('Fabrikam', '700050', 'box', 'ITEM-0003'),
]

# Product names without a usable code, matched in capitals with every run of blanks as one blank (distributor, product_name, item_no)
PRODUCT_NAME = [  # example rows
    ('Proseware', 'EXAMPLE BOX 500G', 'ITEM-0001'),
    ('Proseware', 'EXAMPLE BX. 500 G', 'ITEM-0001'),
    ('Proseware', 'EXAMPLE BOTTLE 100ML', 'ITEM-0002'),
]

# Proseware counts these items in units; gold counts packs
UNITS_PER_PACK = {'ITEM-0002': 10, 'ITEM-0003': 20}  # example values

# Products that Business Central holds under two item numbers; every gold table holds the main number (alternate: main)
TWIN_ITEM_CODE = {'ITEM-0004': 'ITEM-0003'}  # example value

# The distributors: the distributor's own Business Central customer (Tailspin is no Business Central customer), the Business Central customer whose invoice prices
# value the sell-out (Tailspin buys from Litware and takes Litware's) and the wholesale-ERP partner id
# (distributor, customer_no, price_customer_no, wholesale_erp_partner_id)
DISTRIBUTORS = [  # example numbers
    ('Fabrikam', 'CUST-1001', 'CUST-1001', 11),
    ('Litware', 'CUST-1002', 'CUST-1002', 12),
    ('Proseware', 'CUST-1003', 'CUST-1003', 13),
    ('Adatum', 'CUST-1004', 'CUST-1004', 14),
    ('Tailspin', None, 'CUST-1002', None),
]

# The year of the plan workbook: the workbook holds months and no year. Contoso names the year; a new plan year is a change here.
PLAN_YEAR = 2026

# The daily plan. A working day is Monday to Friday and not in PLAN_CLOSING_DAYS. Each working day of a plan month weighs its weekday
# factor times its position factor, over the sum of the month. Measured from a year of daily sell-out, each working day against the average working day of its month; Contoso approves the factors, and new factors are a change here.
PLAN_WEEKDAY_FACTOR = {0: 1.2, 1: 0.9, 2: 0.9, 3: 0.9, 4: 1.1}  # Monday is 0; example values
PLAN_POSITION_FACTOR = [(5, 0.8), (10, 0.9), (15, 1.0)]  # (up to this working day of the month, factor); example values
PLAN_LATE_FACTOR = 1.2  # from working day 16 to the second-last; example value
PLAN_LAST_DAY_FACTOR = 1.5  # the last working day of the month; example value
# The days of the plan year on which Contoso and the distributors do not sell: no plan falls on them.
PLAN_CLOSING_DAYS = {dt.date(2026, 1, 1), dt.date(2026, 5, 1), dt.date(2026, 12, 25)}  # example days

# The first year of the calendar dbo.date: the year of the oldest date in a gold table.
CALENDAR_FIRST_YEAR = 2023

# One row per Contoso family: (product family in Business Central, market family, class code of the market in the customs
# records or None, material as the customs files write it where one material sits under several class codes, else None).
# The market family is one name for each kind of product, whatever its spelling in either source
MARKET_FAMILY = [  # example rows
    ("Dish soap", "Dish soap", "C0102", None),
    ("Shampoo for dry hair", "Shampoo", "D0201", None),
    ("Shampoo + conditioner", "Shampoo + conditioner", None, "Shampoo, Conditioner"),
]

# The main group of a record: the first letter of its class code (the first level of the product classification)
CLASS_GROUP = {  # example groups
    "A": "A Food", "B": "B Beverages", "C": "C Household care", "D": "D Personal care", "E": "E Home textiles", "F": "F Toys and games",
    "G": "G Garden", "H": "H Pet care", "K": "K Tools", "Z": "Z Various",
}

# Contoso's finished-goods stores in Business Central and the role of each: the central store supplies the distributors; a production
# store holds stock produced and not yet moved to the central store. Every other location code is left out.
FINISHED_GOODS_STORE = {"STORE-1": "production", "STORE-2": "Central"}  # example codes

# The expiry groups of a lot that end a number of months after the day of the run, that day included, the nearest first
# (expiry_band_no, months). The other groups: 1 expired, 4 later than the last row here, 5 no expiry date
EXPIRY_BAND_MONTHS = [(2, 6), (3, 12)]


# Contoso's product groups: the group of the sales agents and the group of the field representatives of an item; an item outside
# this list is in the group Other of both (item_no, agent_group, fieldrep_group)
PRODUCT_GROUP = [  # example rows
    ('ITEM-0001', 'Focus', 'Standard'),
    ('ITEM-0002', 'Standard', None),
]

# Contoso's territory: the sales agent (AG1, AG2 and so on) and the field representative (FR1, FR2 and so on) of a wholesale-ERP place; the codes stand for
# the people, and a place can have one and not the other (place_id, agent, fieldrep)
TERRITORY = [  # example rows
    (1, 'AG1', 'FR1'),
    (2, 'AG2', 'FR1'),
    (3, 'AG2', None),
]

# The Business Central customers that are related companies of Contoso: customer type AFFILIATE instead of the posting group
RELATED_CUSTOMERS = {'CUST-1099'}  # example number

# The wholesale ERP places that are one place under two names: the name found and the name the place reads as
PLACE_SAME_NAME = {"North Port": "Northport"}  # example row

# The general-ledger accounts of Contoso's commercial credits: a credit memo line on one of these accounts is a commercial credit
# (activities, bonuses, rebates, reimbursements)
CREDIT_NOTE_ACCOUNTS = {"9100", "9200"}  # example accounts

# The credit memo types that count as issued credit notes; return orders are left out
CREDIT_NOTE_MEMO_TYPES = {"CREDIT NOTE", "INVOICE", "SALE"}

# The kinds of commercial credit note, read from the words of the line description in lower case: the first row, in the order of the
# kind id, whose regular expression the description holds gives the kind; the last row matches any description
# (credit_kind_id, credit_kind, pattern)
CREDIT_KIND = [  # example patterns
    (1, "Commercial activities", "commercial"),
    (2, "Product promotion", "promotion"),
    (3, "Tailspin reimbursement", "tailspin"),
    (4, "Bonus", "bonus"),
    (5, "Quarterly", "q[1-4]"),
    (6, "Per agreement", "agreement"),
    (7, "Per invoice", r"\binvoice"),
    (8, "Other kind", ""),
]

# The tax number of Tailspin's depot: Litware's sales to the depot are no sale to a retailer
TAILSPIN_DEPOT_TAX_NO = 1000000001  # example number
# The product names of Litware's credit notes, in lower case
CREDIT_NOTE_NAMES = {"credit slip"}
# The words in the product name of Adatum's credit notes, in lower case
ADATUM_CREDIT_NOTE_WORDS = ["credit note", "credit memo"]
# The product group of an item with no group in PRODUCT_GROUP
OTHER_GROUP = "Other"
# The VAT business posting group of the distributors' accounts: its rate is the item's VAT rate in the report
ITEM_VAT_BUS_GROUP = "DOMESTIC"  # example code
# The wholesale ERP partner types that are no retailer: foreign and VAT-exempt suppliers and buyers
NOT_RETAILER_TYPES = {"Foreign supplier", "Domestic supplier", "Foreign buyer", "VAT-exempt buyer"}
# The word in the description of a credit memo line for an expired product, in lower case
EXPIRED_PRODUCT_WORD = "expired"
# The month names as patterns of lower-case text, in the year's order: the first month that matches is the month named
MONTH_PATTERNS = [(1, "january"), (2, "february"), (3, "march"), (4, "april"), (5, "may"), (6, "june"), (7, "july"), (8, "august"),
                  (9, "september"), (10, "october"), (11, "november"), (12, "december")]

# The types of the data errors that Contoso corrects: kind "mistake" is a wrong value in a file, kind "missing" is an entry that a list
# lacks (error_type_id, kind, name, who corrects)
ERROR_TYPE = [
    (1, "mistake", "Whole month on one day", "distributor"),
    (2, "mistake", "Calculated lines, no sales", "distributor"),
    (3, "mistake", "Product code and name do not match", "distributor"),
    (4, "mistake", "Wrong retailer number", "distributor"),
    (5, "missing", "Retailer not in the list", "Contoso"),
    (6, "missing", "Retailer without a number", "Contoso"),
    (7, "missing", "Unknown product", "Contoso"),
]
# The first day of the sales whose missing retailers Contoso completes: most files of the year before hold no tax number
MISSING_RETAILER_FROM = dt.date(2026, 1, 1)
# A closed month of a distributor with at least this many rows, all on one day, is a month on one day
ONE_DAY_MONTH_ROWS = 100
# A product name has a usual item when it holds at least this many rows and this share of them on one item
USUAL_ITEM_ROWS, USUAL_ITEM_SHARE = 20, 0.95

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# RULES: plain functions over the silver tables; build_sell_out, build_stock, build_plan, build_plan_day, build_promotion, build_customs_import and
# build_store_stock return the gold facts as DataFrames; build_item, build_distributor, build_customer, build_retailer, build_place
# and build_date return the dimensions; build_sell_in returns the sell-in; build_payment, build_credit_note and build_balance return the
# receivables; orphan_counts counts fact keys with no dimension row; row_check finds an empty or shrunken load before the writes.

FIELDS = ["distributor", "date", "item_no", "product_code", "product_name", "quantity", "tax_no", "client_name", "place_id",
          "document_no", "unit_price", "value", "file_name", "row_number"]
SCHEMA = pa.schema([
    ("distributor", pa.string()), ("date", pa.date32()), ("item_no", pa.string()), ("product_code", pa.string()),
    ("product_name", pa.string()), ("quantity", pa.float64()), ("tax_no", pa.int64()), ("client_name", pa.string()),
    ("place_id", pa.int64()), ("fieldrep_place_id", pa.int64()),
    ("document_no", pa.string()), ("unit_price", pa.float64()), ("value", pa.float64()), ("file_name", pa.string()),
    ("row_number", pa.int64()),
])


def text(value):
    """A text cell as text; an empty cell (None or NaN) as an empty text."""
    return value if isinstance(value, str) else ""


def whole_number_text(value):
    """A code counts only when every character is a digit; leading zeros drop."""
    s = text(value).strip()
    return str(int(s)) if s.isdigit() else None


TAX_NO_DIGITS = 10  # example length; a number of any other length is a placeholder, not a retailer


def name_key(name):
    return " ".join(name.upper().split()) if isinstance(name, str) else ""


def adatum_name(name):
    """Adatum's retailer name in capitals, without dots, commas and quotes, with every spelling of L.L.C as LLC."""
    if not text(name):
        return None
    s = name.upper().replace('"', " ")
    s = s.replace("L.L.C.", " LLC").replace("L.L.C", " LLC").replace("L L C", " LLC")
    s = " ".join(s.replace(".", " ").replace(",", " ").split())
    return s or None


def client_key(distributor, client_code, client_name):
    if distributor == "Litware":
        digits = "".join(ch for ch in text(client_code) if ch.isdigit())
        return str(int(digits)) if digits else None
    if distributor == "Fabrikam":
        return whole_number_text(client_code)
    if distributor == "Adatum":
        return adatum_name(client_name)
    return None


def pick_first(frame, keys, order, ascending):
    """One row per key: the first after sorting."""
    return frame.sort_values(keys + order, ascending=[True] * len(keys) + ascending, kind="mergesort").drop_duplicates(keys)


# Business Central codes: the credit memo type of a correction (a return is RETURN); the applies-to document type Invoice
CORRECTION_MEMO_TYPE = "SALE"
APPLIES_TO_INVOICE = 2


def cancelling_credit_memos(credit_headers):
    """The credit memos of the type SALE whose applies-to document is an invoice, with that invoice."""
    return credit_headers[(credit_headers["type"] == CORRECTION_MEMO_TYPE)
                          & (credit_headers["applies_to_doc_type"] == APPLIES_TO_INVOICE)
                          & credit_headers["applies_to_doc_no"].fillna("").ne("")]


def price_history(items, lines, headers, credit_lines, credit_headers, issues, issue_lines, today):
    """Contoso's price to each price customer per item and day, excl. VAT: Business Central item invoice lines and the wholesale ERP wholesale invoices
    (document type 1) to the distributors, up to today; items with two codes under the main code; one day's invoices quantity-weighted.
    An invoice line that a corrective credit memo cancels gives no price."""
    price_customers = {c for _, _, c, _ in DISTRIBUTORS}
    partners = {p: c for _, _, c, p in DISTRIBUTORS if p is not None}
    k = lines[(lines["type"] == 2) & lines["sell_to_customer_no"].isin(price_customers) & (lines["quantity"] > 0)
              & (lines["posting_date"] <= today)]
    # Business rule: an invoice line that a corrective credit memo cancels is no price. A credit memo of the type SALE whose
    # applies-to document is an invoice takes its item lines off that invoice, item by item at the same unit price; a return
    # (RETURN) cancels no price
    linked = cancelling_credit_memos(credit_headers)
    cancel = credit_lines[credit_lines["type"] == 2].merge(linked[["document_no", "applies_to_doc_no"]], on="document_no")
    cancelled = cancel.groupby(["applies_to_doc_no", "no", "unit_price"], as_index=False)["quantity"].sum()
    keys = ["document_no", "sell_to_customer_no", "no", "posting_date", "unit_price", "vat_percent"]
    k = k.groupby(keys, as_index=False, dropna=False)["quantity"].sum().merge(
        cancelled.rename(columns={"applies_to_doc_no": "document_no", "quantity": "cancelled"}),
        on=["document_no", "no", "unit_price"], how="left")
    k["quantity"] = k["quantity"] - k["cancelled"].fillna(0.0)
    k = k[k["quantity"] > 0]
    k = k.merge(headers[["document_no", "prices_including_vat"]], on="document_no", how="inner")
    net = k["unit_price"].where(k["prices_including_vat"] != 1, k["unit_price"] / (1 + k["vat_percent"] / 100))
    business_central = pd.DataFrame({"customer_no": k["sell_to_customer_no"], "item_no": k["no"], "price_date": k["posting_date"],
                            "quantity": k["quantity"], "amount": k["quantity"] * net})
    listed = {r[0]: r[1] for r in ITEM_CODE if r[1] is not None}
    item_of_wholesale_erp = {}
    for item_no in sorted(items["item_no"]):
        item_of_wholesale_erp.setdefault(listed.get(item_no, item_no), []).append(item_no)
    i = issues[(issues["document_type_id"] == 1) & issues["partner_id"].isin(partners) & (issues["document_date"] <= today)]
    x = issue_lines[issue_lines["quantity"] > 0].merge(i, left_on="goods_issue_id", right_on="id", how="inner")
    x = x.assign(item_no=x["item_id"].astype(str).map(item_of_wholesale_erp)).explode("item_no").dropna(subset=["item_no"])
    wholesale_erp = pd.DataFrame({"customer_no": x["partner_id"].map(partners), "item_no": x["item_no"], "price_date": x["document_date"],
                          "quantity": x["quantity"], "amount": x["quantity"] * x["selling_price"] / (1 + x["vat_percent"] / 100)})
    both = pd.concat([business_central, wholesale_erp], ignore_index=True)
    both["item_no"] = both["item_no"].map(lambda s: TWIN_ITEM_CODE.get(s, s))
    by_day = both.groupby(["customer_no", "item_no", "price_date"], as_index=False)[["quantity", "amount"]].sum()
    by_day["price"] = by_day["amount"] / by_day["quantity"]
    return by_day[["customer_no", "item_no", "price_date", "price"]]


def item_matcher(items):
    """The item of a distributor's product: the distributor's code (the listed code, else the item's own number), then the codes
    outside the list, then a word of the product name for a code that stands for several items, then the product name."""
    columns = {"Litware": 2, "Fabrikam": 3, "Adatum": 4, "Tailspin": 5}
    listed_rows = {r[0]: r for r in ITEM_CODE}
    candidates = []
    for item_no in items["item_no"]:
        r = listed_rows.get(item_no)
        for distributor, col in columns.items():
            code = r[col] if r is not None and r[col] is not None else None
            candidates.append((distributor, code or item_no, 0 if code else 1, item_no))
    candidates.sort()
    item_of_code = {}
    for distributor, code, _, item_no in candidates:
        item_of_code.setdefault((distributor, code), item_no)
    extra = {(d, c): i for d, c, w, i in PRODUCT_CODE if w is None}
    by_word = [(d, c, w, i) for d, c, w, i in PRODUCT_CODE if w is not None]
    named = {(d, name_key(n)): i for d, n, i in PRODUCT_NAME}

    def match(distributor, code, name):
        if isinstance(code, str) and code:
            found = item_of_code.get((distributor, code)) or extra.get((distributor, code))
            if found:
                return found
            for d, c, word, item_no in by_word:
                if d == distributor and c == code and word.lower() in text(name).lower():
                    return item_no
        return named.get((distributor, name_key(name)))

    return match


def build_sell_out(sell_out, tailspin_buyer, items, lines, headers, credit_lines, credit_headers, issues, issue_lines, today):
    """The gold sell-out from the silver tables (DataFrames with the silver column names)."""
    s = sell_out[sell_out["excluded_reason"].isna() & (sell_out["blocking"] != True)].copy()
    s["date"] = s["date"].where(s["date"].notna(), s["period"])
    s["code"] = pd.Series([whole_number_text(v) for v in s["product_code"]], index=s.index, dtype="object")
    s["tax_no"] = pd.Series([int(n) if pd.notna(n) and len(str(int(n))) == TAX_NO_DIGITS else None for n in s["tax_no"]], index=s.index, dtype="object")

    # tax number: silver holds the corrected number; a missing tax number comes from the same client: the tax number with the most rows, then the latest, then the lowest
    s["client_key"] = [client_key(d, cc, cn) for d, cc, cn in zip(s["distributor"], s["client_code"], s["client_name"])]
    known = s[s["tax_no"].notna() & s["client_key"].notna()]
    known = known.groupby(["distributor", "client_key", "tax_no"], as_index=False).agg(rows=("date", "size"), last_date=("date", "max"))
    best = pick_first(known, ["distributor", "client_key"], ["rows", "last_date", "tax_no"], [False, False, True])
    tax_no_of_client = {(d, k): n for d, k, n in zip(best["distributor"], best["client_key"], best["tax_no"])}
    s["tax_no"] = pd.Series([n if n is not None or k is None else tax_no_of_client.get((d, k))
                          for d, k, n in zip(s["distributor"], s["client_key"], s["tax_no"])], index=s.index, dtype="object")

    # Rows that are no sale to a retailer: Litware's credit notes ("credit slip" with no numeric code), Litware's sales to Tailspin's depot,
    # Adatum's credit notes ("credit note" or "credit memo" in the product name)
    name_lower = s["product_name"].fillna("").str.strip().str.lower()
    litware, adatum = s["distributor"] == "Litware", s["distributor"] == "Adatum"
    drop = (litware & s["code"].isna() & name_lower.isin(CREDIT_NOTE_NAMES)) | (litware & (s["tax_no"] == TAILSPIN_DEPOT_TAX_NO)) \
        | (adatum & name_lower.str.contains("|".join(ADATUM_CREDIT_NOTE_WORDS), regex=True))
    s = s[~drop].copy()

    # Tailspin: a product name that carries exactly one code elsewhere in Tailspin's rows lends the code to its rows without one
    s["name_key"] = s["product_name"].map(name_key)
    tailspin = s["distributor"] == "Tailspin"
    coded = s[tailspin & s["code"].notna() & (s["name_key"] != "")].drop_duplicates(["name_key", "code"])
    one_code = coded.groupby("name_key")["code"].agg(list)
    code_of_name = {k: v[0] for k, v in one_code.items() if len(v) == 1}
    fill = tailspin & s["code"].isna()
    s["code"] = pd.Series([code_of_name.get(k) if f else c for f, k, c in zip(fill, s["name_key"], s["code"])], index=s.index, dtype="object")

    # Place: silver holds the place of the city; a row without a place takes the usual place of its tax number (most rows, then the lower place id)
    placed = s[s["tax_no"].notna() & s["place_id"].notna()].groupby(["tax_no", "place_id"], as_index=False).agg(rows=("date", "size"))
    usual = pick_first(placed, ["tax_no"], ["rows", "place_id"], [False, True])
    place_of_tax_no = dict(zip(usual["tax_no"], usual["place_id"]))
    s["place_id"] = [p if pd.notna(p) or n is None else place_of_tax_no.get(n) for p, n in zip(s["place_id"], s["tax_no"])]

    # Tailspin: a row without a tax number takes the tax number of its buyer name and town from Contoso's workbook TailspinTaxNo.xlsx
    # (silver sharepoint.tailspin_buyer); a buyer and town listed twice with different tax numbers gets no tax number
    b = tailspin_buyer[tailspin_buyer["excluded_reason"].isna() & (tailspin_buyer["blocking"] != True) & tailspin_buyer["tax_no"].notna()]
    found = {}
    for c, p, n in zip(b["client_name"], b["place_id"], b["tax_no"]):
        found.setdefault((text(c).strip(), int(p) if pd.notna(p) else None), set()).add(int(n))
    buyer_tax_no = {k: next(iter(v)) for k, v in found.items() if len(v) == 1}
    tailspin_rows = s["distributor"] == "Tailspin"
    s["tax_no"] = pd.Series([buyer_tax_no.get((text(c).strip(), int(p))) if d and n is None and pd.notna(p) else n
                          for d, c, n, p in zip(tailspin_rows, s["client_name"], s["tax_no"], s["place_id"])], index=s.index, dtype="object")

    # Item: the shared match of a distributor's product
    match = item_matcher(items)
    s["item_no"] = [match(d, c, n) for d, c, n in zip(s["distributor"], s["code"], s["product_name"])]

    # Proseware counts some items in units: divided into packs; a row with neither a date nor an item is no sale
    proseware = s["distributor"] == "Proseware"
    s.loc[proseware, "quantity"] = s.loc[proseware, "quantity"] / s.loc[proseware, "item_no"].map(lambda i: UNITS_PER_PACK.get(i, 1))
    s = s[~(s["date"].isna() & s["item_no"].isna())].copy()

    # Price: the price on the latest invoice date before the sale date to the distributor's price customer, without the invoice lines
    # that a corrective credit memo cancels; else the first invoice date;
    # else the item-card price of a finished good; else none
    history = {}
    for (customer, item_no), h in price_history(items, lines, headers, credit_lines, credit_headers, issues, issue_lines,
                                                today).sort_values("price_date").groupby(
            ["customer_no", "item_no"]):
        history[(customer, item_no)] = (list(h["price_date"]), list(h["price"]))
    price_customer = {d: c for d, _, c, _ in DISTRIBUTORS}
    card = {i: p for i, p in zip(items["item_no"], items["unit_price"]) if str(i).startswith("ITEM-")}

    def unit_price(distributor, item_no, sale_date):
        if item_no is None:
            return None
        h = history.get((price_customer.get(distributor), TWIN_ITEM_CODE.get(item_no, item_no)))
        if h is None:
            return card.get(item_no)
        dates, prices = h
        n = bisect.bisect_left(dates, sale_date) if sale_date is not None else 0
        return prices[n - 1] if n > 0 else prices[0]

    s["unit_price"] = [unit_price(d, i, t) for d, i, t in zip(s["distributor"], s["item_no"], s["date"])]
    s["value"] = s["quantity"] * s["unit_price"].astype("float64")
    s["tax_no"] = s["tax_no"].astype("Int64")
    s["place_id"] = pd.to_numeric(s["place_id"]).astype("Int64")
    return s[FIELDS].sort_values(["distributor", "file_name", "row_number"], kind="mergesort").reset_index(drop=True)



STOCK_FIELDS = ["distributor", "month_end", "count_date", "item_no", "product_code", "product_name", "packs", "lot", "expiry_date",
                "unit_price", "value", "file_name", "row_number"]
STOCK_SCHEMA = pa.schema([
    ("distributor", pa.string()), ("month_end", pa.date32()), ("count_date", pa.date32()), ("item_no", pa.string()),
    ("product_code", pa.string()), ("product_name", pa.string()), ("packs", pa.float64()), ("lot", pa.string()),
    ("expiry_date", pa.date32()), ("unit_price", pa.float64()), ("value", pa.float64()), ("file_name", pa.string()),
    ("row_number", pa.int64()),
])
COUNT_WEEK_DAYS = 7  # a count in the first days of a month stands for the previous month's end


def build_stock(stock, items, sell_out):
    """The gold stock counts from the silver tables (DataFrames with the silver column names)."""
    s = stock[stock["excluded_reason"].isna() & (stock["blocking"] != True)].copy()

    # A row without a code takes the code that the same distributor writes for the same product name in its other rows,
    # when that name carries exactly one code
    s["name_key"] = s["product_name"].map(name_key)
    s["product_code"] = s["product_code"].map(lambda v: text(v).strip() or None)
    coded = s[s["product_code"].notna() & (s["name_key"] != "")].drop_duplicates(["distributor", "name_key", "product_code"])
    codes = coded.groupby(["distributor", "name_key"])["product_code"].agg(list)
    code_of_name = {k: v[0] for k, v in codes.items() if len(v) == 1}
    # else the code that the distributor's sell-out carries for that name, again only when the name carries exactly one code
    sold = sell_out[sell_out["excluded_reason"].isna() & (sell_out["blocking"] != True)]
    sold = sold[["distributor", "product_code", "product_name"]].drop_duplicates()
    sold = sold.assign(name_key=sold["product_name"].map(name_key), code=sold["product_code"].map(whole_number_text))
    sold = sold[sold["code"].notna() & (sold["name_key"] != "")].drop_duplicates(["distributor", "name_key", "code"])
    sold_codes = sold.groupby(["distributor", "name_key"])["code"].agg(list)
    code_of_name = {k: v[0] for k, v in sold_codes.items() if len(v) == 1 and k not in codes.index} | code_of_name
    s["product_code"] = pd.Series([c if isinstance(c, str) else code_of_name.get((d, k))
                                   for d, k, c in zip(s["distributor"], s["name_key"], s["product_code"])], index=s.index, dtype="object")

    # The month end the count stands for: the end of the month of the count date less COUNT_WEEK_DAYS days
    shifted = pd.to_datetime(s["count_date"]) - pd.Timedelta(days=COUNT_WEEK_DAYS)
    s["month_end"] = (shifted + pd.offsets.MonthEnd(0)).dt.date

    # Item: the shared match of a distributor's product; price: the item card's price of a finished good
    match = item_matcher(items)
    s["item_no"] = [match(d, whole_number_text(c), n) for d, c, n in zip(s["distributor"], s["product_code"], s["product_name"])]
    card = {i: p for i, p in zip(items["item_no"], items["unit_price"]) if str(i).startswith("ITEM-")}
    s["unit_price"] = pd.Series([card.get(i) if i is not None else None for i in s["item_no"]], index=s.index, dtype="float64")
    s["value"] = s["packs"] * s["unit_price"]
    return s[STOCK_FIELDS].sort_values(["distributor", "file_name", "row_number"], kind="mergesort").reset_index(drop=True)


PLAN_FIELDS = ["distributor", "date", "item_no", "place_id", "plan_quantity", "plan_value", "fieldrep_plan_quantity",
               "fieldrep_plan_value", "fieldrep_sku", "file_name", "row_number"]
PLAN_SCHEMA = pa.schema([
    ("distributor", pa.string()), ("date", pa.date32()), ("item_no", pa.string()), ("place_id", pa.int64()),
    ("fieldrep_place_id", pa.int64()), ("plan_quantity", pa.float64()), ("plan_value", pa.float64()), ("fieldrep_plan_quantity", pa.float64()),
    ("fieldrep_plan_value", pa.float64()), ("fieldrep_sku", pa.bool_()), ("file_name", pa.string()), ("row_number", pa.int64()),
])


def build_plan(plan):
    """The gold plan from the silver plan (a DataFrame with the silver column names)."""
    s = plan[plan["excluded_reason"].isna() & (plan["blocking"] != True)].copy()

    # Silver holds the clean name of each distributor; a name outside DISTRIBUTORS is no distributor
    names = {d for d, _, _, _ in DISTRIBUTORS}
    s["distributor"] = pd.Series([d if d in names else None for d in s["distributor"]], index=s.index, dtype="object")

    # The date of a plan line is the first day of its month in PLAN_YEAR; a month outside 1 to 12 has no date
    s["date"] = [dt.date(PLAN_YEAR, int(m), 1) if pd.notna(m) and 1 <= int(m) <= 12 else None for m in s["month"]]

    # A representatives' SKU is an item with a representatives' plan line, a planned quantity or value other than zero, under any item
    # number of the item
    main_no = s["item_no"].map(lambda i: TWIN_ITEM_CODE.get(i, i))
    fieldrep = (s["fieldrep_plan_quantity"].fillna(0) != 0) | (s["fieldrep_plan_value"].fillna(0) != 0)
    s["fieldrep_sku"] = main_no.isin(set(main_no[fieldrep]))
    s["place_id"] = s["place_id"].astype("Int64")
    return s[PLAN_FIELDS].sort_values(["file_name", "row_number"], kind="mergesort").reset_index(drop=True)


PLAN_VALUE_FIELDS = ["plan_quantity", "plan_value", "fieldrep_plan_quantity", "fieldrep_plan_value"]


def plan_day_weights(year, closing_days):
    """The weight of each working day of each month of the year: the weekday factor times the position factor, over the month's sum."""
    rows = []
    for month in range(1, 13):
        first = dt.date(year, month, 1)
        following = dt.date(year + month // 12, month % 12 + 1, 1)
        working = [first + dt.timedelta(days=i) for i in range((following - first).days)]
        working = [d for d in working if d.weekday() < 5 and d not in closing_days]
        raw = []
        for rank, day in enumerate(working, start=1):
            if rank == len(working):
                position = PLAN_LAST_DAY_FACTOR
            else:
                position = next((f for upto, f in PLAN_POSITION_FACTOR if rank <= upto), PLAN_LATE_FACTOR)
            raw.append(PLAN_WEEKDAY_FACTOR[day.weekday()] * position)
        rows += [(first, day, r / sum(raw)) for day, r in zip(working, raw)]
    return pd.DataFrame(rows, columns=["month", "day", "weight"])


def build_plan_day(plan, weights):
    """The daily plan: every gold plan row with a date spread over the working days of its month by the day weights."""
    d = plan[plan["date"].notna()].merge(weights, left_on="date", right_on="month", how="inner")
    d[PLAN_VALUE_FIELDS] = d[PLAN_VALUE_FIELDS].mul(d["weight"], axis=0)
    d["date"] = d["day"]
    return d[PLAN_FIELDS].sort_values(["file_name", "row_number", "date"], kind="mergesort").reset_index(drop=True)


def plan_day_gaps(plan, plan_day, tolerance=1e-6):
    """The plan rows with a date whose days do not add up to the row, in any planned quantity or value."""
    keys = ["file_name", "row_number"]
    lines = plan[plan["date"].notna()].set_index(keys)[PLAN_VALUE_FIELDS].fillna(0.0)
    days = plan_day.groupby(keys)[PLAN_VALUE_FIELDS].sum(min_count=1).reindex(lines.index).fillna(0.0)
    gap = (days - lines).abs()
    return gap[(gap > tolerance).any(axis=1)]


PROMOTION_FIELDS = ["item_no", "start_date", "end_date", "quantity_step", "discount", "tax_no", "file_name", "row_number"]
PROMOTION_SCHEMA = pa.schema([
    ("item_no", pa.string()), ("start_date", pa.date32()), ("end_date", pa.date32()), ("quantity_step", pa.float64()),
    ("discount", pa.float64()), ("tax_no", pa.int64()), ("file_name", pa.string()), ("row_number", pa.int64()),
])


def build_promotion(promotion):
    """The gold promotions from the silver promotions: every counted row as it is; an empty tax number means every retailer."""
    s = promotion[promotion["excluded_reason"].isna() & (promotion["blocking"] != True)].copy()
    s["tax_no"] = s["tax_no"].astype("Int64")
    return s[PROMOTION_FIELDS].sort_values(["file_name", "row_number"], kind="mergesort").reset_index(drop=True)


SECURITY_FIELDS = ["user", "culture", "role", "privilege", "file_name", "row_number"]
SECURITY_SCHEMA = pa.schema([
    ("user", pa.string()), ("culture", pa.string()), ("role", pa.string()), ("privilege", pa.string()), ("file_name", pa.string()), ("row_number", pa.int64()),
])


def build_security(security):
    """The gold users of the report from the silver list: every counted row as it is."""
    s = security[security["excluded_reason"].isna() & (security["blocking"] != True)]
    return s[SECURITY_FIELDS].sort_values(["file_name", "row_number"], kind="mergesort").reset_index(drop=True)


CUSTOMS_FIELDS = ["year", "importer_name", "class_code", "material", "product_name", "product_form", "variant",
                  "package_size", "quantity", "import_price", "total_value_import", "manufacturer_name", "origin_country",
                  "usage_group", "primary_segment", "secondary_segment", "market_family", "class_group",
                  "file_name", "row_number"]
CUSTOMS_SCHEMA = pa.schema(
    [("year", pa.int64())]
    + [(f, pa.string()) for f in ["importer_name", "class_code", "material", "product_name", "product_form",
                                  "variant", "package_size"]]
    + [(f, pa.float64()) for f in ["quantity", "import_price", "total_value_import"]]
    + [(f, pa.string()) for f in ["manufacturer_name", "origin_country", "usage_group", "primary_segment",
                                  "secondary_segment", "market_family", "class_group", "file_name"]]
    + [("row_number", pa.int64())]
)


def build_customs_import(customs):
    """The gold customs import records from the silver table (a DataFrame with the silver column names)."""
    s = customs[customs["excluded_reason"].isna() & (customs["blocking"] != True)].copy()

    # Market family: by the class code and the material where the list names a material, else by the class code alone;
    # a record of no Contoso market has none
    by_material = {(a, c): m for _, m, a, c in MARKET_FAMILY if a is not None and c is not None}
    by_class = {a: m for _, m, a, c in MARKET_FAMILY if a is not None and c is None}
    s["market_family"] = [by_material.get((a, c)) or by_class.get(a)
                             for a, c in zip(s["class_code"], s["material"])]

    # main group: the first letter of the class code in capitals; a code that starts with no listed letter has none
    s["class_group"] = [CLASS_GROUP.get((a or "").strip()[:1].upper()) for a in s["class_code"]]
    s["year"] = s["year"].astype("int64")
    return s[CUSTOMS_FIELDS].sort_values(["file_name", "row_number"], kind="mergesort").reset_index(drop=True)


STORE_STOCK_FIELDS = ["stock_date", "is_current", "item_no", "location_code", "store", "quantity", "unit_price", "unit_cost"]
STORE_STOCK_SCHEMA = pa.schema([
    ("stock_date", pa.date32()), ("is_current", pa.bool_()), ("item_no", pa.string()), ("location_code", pa.string()),
    ("store", pa.string()), ("quantity", pa.float64()), ("unit_price", pa.float64()), ("unit_cost", pa.float64()),
])


def month_end(day):
    return (pd.Timestamp(day) + pd.offsets.MonthEnd(0)).date()


def build_store_stock(ledger, items, today):
    """Contoso's stock in its finished-goods stores from the Business Central item ledger: one row per item and store at every
    month end before today, and one row per item and store today, with the item card's price and cost."""
    s = ledger[ledger["location_code"].isin(FINISHED_GOODS_STORE)].copy()
    s["posting_date"] = pd.to_datetime(s["posting_date"]).dt.date
    s["quantity"] = s["quantity"].astype("float64")

    # Today: the sum of every entry of the item and store, whatever its posting date
    current = s.groupby(["item_no", "location_code"], as_index=False)["quantity"].sum()
    current["stock_date"], current["is_current"] = today, True

    # Month end: the sum of the entries posted on or before the month end, for each month end from the item's first entry in
    # the store to the last month end before today
    s["month_end"] = [month_end(d) for d in s["posting_date"]]
    moves = s.groupby(["item_no", "location_code", "month_end"])["quantity"].sum()
    last = month_end(pd.Timestamp(today) - pd.offsets.MonthEnd(1))
    rows = []
    for (item_no, location_code), group in moves.groupby(level=[0, 1]):
        by_month = group.droplevel([0, 1])
        months = pd.date_range(min(by_month.index), last, freq=pd.offsets.MonthEnd()).date if min(by_month.index) <= last else []
        running = by_month.reindex(months, fill_value=0.0).cumsum() if len(months) else []
        for stock_date, quantity in (running.items() if len(months) else []):
            rows.append((item_no, location_code, quantity, stock_date))
    history = pd.DataFrame(rows, columns=["item_no", "location_code", "quantity", "stock_date"])
    history["is_current"] = False

    out = pd.concat([history, current], ignore_index=True)
    # The item card's price and cost; a ledger item with no item card is left out
    card = items[["item_no", "unit_price", "unit_cost"]].drop_duplicates("item_no")
    out = out.merge(card, on="item_no", how="inner")
    out["store"] = out["location_code"].map(FINISHED_GOODS_STORE)
    return out[STORE_STOCK_FIELDS].sort_values(["stock_date", "location_code", "item_no"], kind="mergesort").reset_index(drop=True)


STORE_STOCK_LOT_FIELDS = ["item_no", "location_code", "store", "lot", "expiry_date", "quantity", "unit_price", "stock_value", "expiry_band_no"]
STORE_STOCK_LOT_SCHEMA = pa.schema([
    ("item_no", pa.string()), ("location_code", pa.string()), ("store", pa.string()), ("lot", pa.string()),
    ("expiry_date", pa.date32()), ("quantity", pa.float64()), ("unit_price", pa.float64()), ("stock_value", pa.float64()),
    ("expiry_band_no", pa.int64()),
])
NO_DATE_YEAR = 1753  # Business Central writes an empty date as 1 January 1753


def expiry_band_no(expiry_date, today):
    """The one expiry group of a lot: 1 expired before today, the groups of EXPIRY_BAND_MONTHS, 4 later, 5 no expiry date."""
    if pd.isna(expiry_date):
        return 5
    if expiry_date < today:
        return 1
    for band_no, months in EXPIRY_BAND_MONTHS:
        if expiry_date <= (pd.Timestamp(today) + pd.DateOffset(months=months)).date():
            return band_no
    return 4


def build_store_stock_lot(ledger, items, today):
    """Contoso's stock today in its finished-goods stores by lot: the remaining quantity of the open item ledger entries, one row per
    item, store, lot and expiry date, with the item card's price, the value at that price and the expiry group. An expired lot stays;
    a lot without a number or a date has none."""
    s = ledger[ledger["location_code"].isin(FINISHED_GOODS_STORE) & (ledger["open"] == 1)].copy()
    s["lot"] = [lot if isinstance(lot, str) and lot.strip() else None for lot in s["lot"]]
    s["expiry_date"] = [d if pd.notna(d) and d.year > NO_DATE_YEAR else None for d in s["expiry_date"]]
    s["quantity"] = s["remaining_quantity"].astype("float64")
    out = s.groupby(["item_no", "location_code", "lot", "expiry_date"], as_index=False, dropna=False)["quantity"].sum()
    # The item card's price; a ledger item with no item card is left out, as in build_store_stock
    out = out.merge(items[["item_no", "unit_price"]].drop_duplicates("item_no"), on="item_no", how="inner")
    out["store"] = out["location_code"].map(FINISHED_GOODS_STORE)
    out["stock_value"] = out["quantity"] * out["unit_price"]
    out["expiry_band_no"] = [expiry_band_no(d, today) for d in out["expiry_date"]]
    return out[STORE_STOCK_LOT_FIELDS].sort_values(["location_code", "item_no", "expiry_date", "lot"], kind="mergesort").reset_index(drop=True)


def store_stock_lot_gaps(store_stock, lots, tolerance=1e-6):
    """The items and stores whose lots do not add up to the stock of today."""
    keys = ["item_no", "location_code"]
    today = store_stock[store_stock["is_current"]].groupby(keys)["quantity"].sum()
    gap = lots.groupby(keys)["quantity"].sum().sub(today, fill_value=0.0)
    return gap[gap.abs() > tolerance]


# Dimensions: one row per key, built from the silver tables and the lists in MAPPINGS; a fact key with no dimension row is counted by
# orphan_counts and never added as an invented row
ITEM_FIELDS = ["item_no", "description", "product_family", "inventory_posting_group", "agent_group", "fieldrep_group", "vat_percent",
               "market_family", "card_unit_price", "card_unit_cost", "card_profit_rate"]
ITEM_SCHEMA = pa.schema([
    ("item_no", pa.string()), ("description", pa.string()), ("product_family", pa.string()), ("inventory_posting_group", pa.string()),
    ("agent_group", pa.string()), ("fieldrep_group", pa.string()), ("vat_percent", pa.float64()), ("market_family", pa.string()),
    ("card_unit_price", pa.float64()), ("card_unit_cost", pa.float64()), ("card_profit_rate", pa.float64()),
])


def build_item(items, vat_setup):
    """The gold item dimension from silver business_central.item and business_central.vat_posting_setup."""
    s = items.drop_duplicates("item_no").copy()
    groups = {i: (a, m) for i, a, m in PRODUCT_GROUP}
    s["agent_group"] = [groups.get(i, (None, None))[0] or OTHER_GROUP for i in s["item_no"]]
    s["fieldrep_group"] = [groups.get(i, (None, None))[1] or OTHER_GROUP for i in s["item_no"]]

    # VAT rate: the rate of the item's VAT product posting group for the business posting group of the distributors
    vat = vat_setup[vat_setup["vat_bus_posting_group"] == ITEM_VAT_BUS_GROUP]
    rate = dict(zip(vat["vat_prod_posting_group"], vat["vat_percent"]))
    s["vat_percent"] = s["vat_prod_posting_group"].map(rate)

    # Market family: the product family compared in capitals without leading and trailing blanks; the first listed row wins, and a
    # product family outside the list stays as Business Central writes the name
    market = {}
    for name, family, _, _ in MARKET_FAMILY:
        market.setdefault(text(name).strip().upper(), family)
    s["market_family"] = [market.get(text(g).strip().upper()) or text(g).strip() or None for g in s["product_family"]]

    # The item card's price calculation: 0 on the card means not set; the profit rate counts only with a price
    s["card_unit_price"] = s["unit_price"].where(s["unit_price"] != 0)
    s["card_unit_cost"] = s["unit_cost"].where(s["unit_cost"] != 0)
    s["card_profit_rate"] = (s["profit_percent"] / 100).where(s["unit_price"] > 0)
    return s[ITEM_FIELDS].sort_values("item_no", kind="mergesort").reset_index(drop=True)


def unlisted_families(item, sell_in):
    """The product familys of the sold items that MARKET_FAMILY does not hold."""
    listed = {text(g).strip().upper() for g, _, _, _ in MARKET_FAMILY}
    sold = {text(g).strip() for g in item.loc[item["item_no"].isin(sell_in["item_no"]), "product_family"]}
    return sorted(g for g in sold if g and g.upper() not in listed)


DISTRIBUTOR_FIELDS = ["distributor", "customer_no", "price_customer_no", "supply_group", "wholesale_erp_partner_id"]
DISTRIBUTOR_SCHEMA = pa.schema([
    ("distributor", pa.string()), ("customer_no", pa.string()), ("price_customer_no", pa.string()), ("supply_group", pa.string()),
    ("wholesale_erp_partner_id", pa.int64()),
])


def build_distributor():
    """The gold distributor dimension from DISTRIBUTORS: the supply group of a distributor is the distributor whose Business Central
    customer is its price customer (a distributor that buys from another counts with it)."""
    by_customer = {c: d for d, c, _, _ in DISTRIBUTORS if c is not None}
    rows = [(d, c, p, by_customer.get(p, d), k) for d, c, p, k in DISTRIBUTORS]
    out = pd.DataFrame(rows, columns=DISTRIBUTOR_FIELDS)
    out["wholesale_erp_partner_id"] = out["wholesale_erp_partner_id"].astype("Int64")
    return out


CUSTOMER_FIELDS = ["customer_no", "name", "city", "customer_posting_group", "customer_type", "distributor"]
CUSTOMER_SCHEMA = pa.schema([(f, pa.string()) for f in CUSTOMER_FIELDS])
RELATED_TYPE = "AFFILIATE"


def build_customer(customers):
    """The gold customer dimension from silver business_central.customer: a related company is AFFILIATE, any other customer its posting group;
    a customer that is a distributor carries the distributor."""
    s = customers.drop_duplicates("customer_no").copy()
    s["customer_type"] = [RELATED_TYPE if c in RELATED_CUSTOMERS else g for c, g in zip(s["customer_no"], s["customer_posting_group"])]
    distributor = {c: d for d, c, _, _ in DISTRIBUTORS if c is not None}
    s["distributor"] = s["customer_no"].map(distributor)
    return s[CUSTOMER_FIELDS].sort_values("customer_no", kind="mergesort").reset_index(drop=True)


RETAILER_FIELDS = ["tax_no", "partner_id", "name"]
RETAILER_SCHEMA = pa.schema([("tax_no", pa.int64()), ("partner_id", pa.int64()), ("name", pa.string())])
MAX_TAX_NO_DIGITS = 18


def tax_no_digits(value):
    """The tax number as a whole number when it holds only digits (1 to MAX_TAX_NO_DIGITS of them), else None."""
    v = text(value).strip()
    return int(v) if v.isdigit() and v.isascii() and len(v) <= MAX_TAX_NO_DIGITS else None


def build_retailer(partners, partner_types):
    """The gold retailer dimension from silver wholesale_erp.partner and wholesale_erp.partner_type: one row per tax number, the partner with the
    lowest id when several share one; partners of a type in NOT_RETAILER_TYPES and partners with no usable number are left out."""
    kinds = dict(zip(partner_types["id"], partner_types["description"]))
    s = partners[partners["partner_type_id"].map(kinds).notna() & ~partners["partner_type_id"].map(kinds).isin(NOT_RETAILER_TYPES)].copy()
    s["tax_no"] = s["tax_number"].map(tax_no_digits)
    s = s[s["tax_no"].notna()].sort_values(["tax_no", "id"], kind="mergesort").drop_duplicates("tax_no")
    out = pd.DataFrame({"tax_no": s["tax_no"].astype("int64"), "partner_id": s["id"].astype("int64"), "name": s["description"]})
    return out[RETAILER_FIELDS].sort_values("tax_no", kind="mergesort").reset_index(drop=True)


PLACE_FIELDS = ["place_id", "place", "agent", "fieldrep"]
PLACE_SCHEMA = pa.schema([("place_id", pa.int64()), ("place", pa.string()), ("agent", pa.string()), ("fieldrep", pa.string())])


def build_place(places):
    """The gold place dimension from silver wholesale_erp.place with the agent and the representative of TERRITORY; a place listed in
    PLACE_SAME_NAME reads under the other name."""
    s = places.drop_duplicates("id").copy()
    s["place"] = [PLACE_SAME_NAME.get(text(n).strip(), text(n).strip()) for n in s["description"]]
    people = {p: (a, m) for p, a, m in TERRITORY}
    s["agent"] = [people.get(i, (None, None))[0] for i in s["id"]]
    s["fieldrep"] = [people.get(i, (None, None))[1] for i in s["id"]]
    s["place_id"] = s["id"].astype("int64")
    return s[PLACE_FIELDS].sort_values("place_id", kind="mergesort").reset_index(drop=True)


DATE_FIELDS = ["date", "year", "quarter", "month", "week", "day_month", "quarter_name", "month_name", "week_name", "day", "week_month",
               "day_week", "day_year", "month_year", "year_month_key", "week_start", "day_initial", "working_day", "month_working_day",
               "working_days", "working_day_index"]
DATE_TEXT_FIELDS = {"quarter_name", "month_name", "week_name", "day", "month_year", "day_initial"}
DATE_SCHEMA = pa.schema([(f, pa.date32() if f in ("date", "week_start") else pa.string() if f in DATE_TEXT_FIELDS else pa.int64())
                         for f in DATE_FIELDS])
MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def build_date(first_year, last_year):
    """The calendar, one row per day of the years. A week starts on Monday, and week 1 of a year or a month holds its first day. A working
    day is Monday to Friday; working_day_index counts the working days from the first day of the calendar."""
    day = pd.Series(pd.date_range(dt.date(first_year, 1, 1), dt.date(last_year, 12, 31)))
    year, month, weekday = day.dt.year, day.dt.month, day.dt.weekday
    monday = day - pd.to_timedelta(weekday, unit="D")
    out = pd.DataFrame({
        "date": day.dt.date, "year": year, "quarter": day.dt.quarter, "month": month,
        # The Mondays passed since the week of the first day of the year or the month
        "week": (day.dt.dayofyear + (weekday - day.dt.dayofyear + 1) % 7 - 1) // 7 + 1,
        "day_month": day.dt.day, "quarter_name": "Q" + day.dt.quarter.astype(str), "month_name": [MONTH_NAMES[m - 1] for m in month],
        "day": [DAY_NAMES[d] for d in weekday],
        "week_month": (day.dt.day + (weekday - day.dt.day + 1) % 7 - 1) // 7 + 1,
        "day_week": weekday + 1, "day_year": day.dt.dayofyear, "month_year": day.dt.strftime("%m/%Y"),
        "year_month_key": year * 100 + month, "week_start": monday.dt.date, "day_initial": [DAY_NAMES[d][:2] for d in weekday],
        "working_day": (weekday < 5).astype("int64")})
    out["week_name"] = "Week " + out["week"].astype(str)
    out["month_working_day"] = out.groupby("year_month_key")["working_day"].cumsum()
    out["working_days"] = out.groupby("year")["working_day"].transform("sum")
    out["working_day_index"] = out["working_day"].cumsum()
    return out[DATE_FIELDS]


def under_main_item(frame):
    """The frame with the main number of TWIN_ITEM_CODE for each alternate item number; every quantity, price and value stays."""
    return frame.assign(item_no=frame["item_no"].map(lambda s: TWIN_ITEM_CODE.get(s, s)))


def with_fieldrep_place(frame, plan, place):
    """The rows of a fact under the main item numbers with `fieldrep_place_id`: the place of the row when the item is a representatives' SKU of
    the plan and the place has a representative, else blank."""
    skus = set(plan.loc[plan["fieldrep_sku"], "item_no"])
    covered = set(place.loc[place["fieldrep"].notna(), "place_id"])
    return frame.assign(fieldrep_place_id=frame["place_id"].where(frame["item_no"].isin(skus) & frame["place_id"].isin(covered)))


def orphan_counts(facts, dimensions):
    """The rows of each fact whose key has a value and no row in the dimension: facts maps a fact name to (frame, {key: dimension name}),
    dimensions maps a dimension name to (frame, key column). Returns {"fact.key": count} for every count above 0."""
    counts = {}
    for fact, (frame, keys) in facts.items():
        for key, dim in keys.items():
            d, column = dimensions[dim]
            known = set(d[column].dropna())
            n = int((frame[key].notna() & ~frame[key].isin(known)).sum())
            if n:
                counts[f"{fact}.{key}"] = n
    return counts


# Sell-in: Contoso's posted sales to its customers, one row per item line of a posted sales invoice or sales credit memo
SELL_IN_FIELDS = ["date", "document_type", "credit_memo_type", "document_no", "line_no", "customer_no", "distributor", "item_no",
                  "quantity", "list_amount", "list_amount_with_vat", "net_amount", "cost_amount"]
SELL_IN_SCHEMA = pa.schema([
    ("date", pa.date32()), ("document_type", pa.string()), ("credit_memo_type", pa.string()), ("document_no", pa.string()),
    ("line_no", pa.int64()), ("customer_no", pa.string()), ("distributor", pa.string()), ("item_no", pa.string()),
    ("quantity", pa.float64()), ("list_amount", pa.float64()), ("list_amount_with_vat", pa.float64()), ("net_amount", pa.float64()),
    ("cost_amount", pa.float64()),
])
# Business Central codes: line type Item; value entry of an item sale; document type of a posted sales invoice and credit memo
ITEM_LINE_TYPE = 2
SALE_ENTRY_TYPE = 1
INVOICE_DOCUMENT_TYPE = 2
CREDIT_MEMO_DOCUMENT_TYPE = 4


def sell_in_lines(lines, headers, value_entries, document_type, value_document_type, sign):
    """The item lines of one kind of posted sales document with the list amounts, the posted net amount and the actual cost."""
    s = lines[lines["type"] == ITEM_LINE_TYPE].merge(
        headers.rename(columns={"type": "header_type"}), on="document_no", how="inner")
    # List price excl. VAT: the unit price is stripped of VAT only when the header says prices include VAT
    vat = 1 + s["vat_percent"] / 100
    with_vat = s["prices_including_vat"] == 1
    unit_ex_vat = s["unit_price"].where(~with_vat, s["unit_price"] / vat)
    unit_with_vat = s["unit_price"].where(with_vat, s["unit_price"] * vat)
    s["list_amount"] = sign * s["quantity"] * unit_ex_vat
    s["list_amount_with_vat"] = sign * s["quantity"] * unit_with_vat
    s["net_amount"] = sign * s["amount"]
    s["quantity"] = sign * s["quantity"]

    # Actual cost: the value entries of the item sale on the document line, incl. cost adjustments; a sale is minus there
    ve = value_entries[(value_entries["item_ledger_entry_type"] == SALE_ENTRY_TYPE) & (value_entries["document_type"] == value_document_type)]
    cost = ve.groupby(["document_no", "document_line_no"], as_index=False)["cost_amount_actual"].sum()
    s = s.merge(cost, left_on=["document_no", "line_no"], right_on=["document_no", "document_line_no"], how="left")
    s["cost_amount"] = -s["cost_amount_actual"].fillna(0.0)

    s["document_type"] = document_type
    s["credit_memo_type"] = s["header_type"] if document_type == "Credit memo" else None
    s["date"] = pd.to_datetime(s["posting_date"]).dt.date
    s["customer_no"] = s["sell_to_customer_no"]
    s["item_no"] = s["no"]
    return s


def build_sell_in(invoice_lines, invoice_headers, credit_lines, credit_headers, value_entries):
    """The gold sell-in from the silver Business Central tables: invoices plus, and credit memos minus."""
    out = pd.concat([
        sell_in_lines(invoice_lines, invoice_headers, value_entries, "Invoice", INVOICE_DOCUMENT_TYPE, 1),
        sell_in_lines(credit_lines, credit_headers, value_entries, "Credit memo", CREDIT_MEMO_DOCUMENT_TYPE, -1),
    ], ignore_index=True)
    # The distributor a customer is: the Business Central customer of a distributor in DISTRIBUTORS; any other customer has none
    distributor = {c: d for d, c, _, _ in DISTRIBUTORS if c is not None}
    out["distributor"] = out["customer_no"].map(distributor)
    out["line_no"] = out["line_no"].astype("int64")
    return out[SELL_IN_FIELDS].sort_values(["date", "document_no", "line_no"], kind="mergesort").reset_index(drop=True)


# Receivables: Contoso's cash receipts from customers, the credit notes Contoso issues, and the customer balances
PAYMENT_FIELDS = ["date", "customer_no", "document_no", "amount"]
PAYMENT_SCHEMA = pa.schema([("date", pa.date32()), ("customer_no", pa.string()), ("document_no", pa.string()), ("amount", pa.float64())])
# Business Central codes: a customer ledger entry balanced against a bank account; document type blank (older receipts)
# and Payment; the initial entry of a detailed customer ledger entry
BANK_ACCOUNT_BALANCE_TYPE = 3
RECEIPT_DOCUMENT_TYPES = {0, 1}
INITIAL_ENTRY_TYPE = 1


def build_payment(ledger, detailed):
    """The gold payments: one row per receipt of the customer ledger balanced against a bank account, not reversed, with the
    credit amount of its initial detailed entry."""
    s = ledger[(ledger["bal_account_type"] == BANK_ACCOUNT_BALANCE_TYPE) & ledger["document_type"].isin(RECEIPT_DOCUMENT_TYPES)
               & (ledger["reversed"] == 0)]
    initial = detailed[detailed["entry_type"] == INITIAL_ENTRY_TYPE][["cust_ledger_entry_no", "credit_amount_lcy"]]
    s = s.merge(initial, left_on="entry_no", right_on="cust_ledger_entry_no", how="inner")
    out = pd.DataFrame({"date": pd.to_datetime(s["posting_date"]).dt.date, "customer_no": s["customer_no"],
                        "document_no": s["document_no"], "amount": s["credit_amount_lcy"]})
    return out[PAYMENT_FIELDS].sort_values(["date", "customer_no", "document_no"], kind="mergesort").reset_index(drop=True)


CREDIT_NOTE_FIELDS = ["date", "credit_month", "document_no", "line_no", "customer_no", "item_no", "account_no", "amount",
                      "commercial_credit", "expired_product", "credit_kind_id", "credit_kind", "description"]
CREDIT_NOTE_SCHEMA = pa.schema([
    ("date", pa.date32()), ("credit_month", pa.date32()), ("document_no", pa.string()), ("line_no", pa.int64()),
    ("customer_no", pa.string()), ("item_no", pa.string()), ("account_no", pa.string()), ("amount", pa.float64()),
    ("commercial_credit", pa.bool_()), ("expired_product", pa.bool_()), ("credit_kind_id", pa.int64()), ("credit_kind", pa.string()),
    ("description", pa.string()),
])
# Business Central codes: credit memo line types general ledger and item
GL_LINE_TYPE = 1
YEAR_PATTERN = re.compile(r"20[0-9][0-9]")


def credit_month(description, posting_date):
    """The month a credit pays for: the month named in the description, in the year written there, else in the posting year, one year
    back when the month named is after the posting month; a description that names no month keeps the posting month."""
    text_lower = text(description).lower()
    month = next((m for m, p in MONTH_PATTERNS if re.search(p, text_lower)), None)
    if month is None:
        return dt.date(posting_date.year, posting_date.month, 1)
    year = YEAR_PATTERN.search(text(description))
    year = int(year.group(0)) if year else posting_date.year - (1 if month > posting_date.month else 0)
    return dt.date(year, month, 1)


def credit_kind(description):
    """The kind of a credit memo line: the first kind of CREDIT_KIND, in the order of the kinds, whose pattern the lower-case description
    holds; the last kind matches any description."""
    text_lower = text(description).lower()
    return next((k, name) for k, name, pattern in CREDIT_KIND if re.search(pattern, text_lower))


def build_credit_note(credit_lines, credit_headers, ledger):
    """The gold credit notes: the general-ledger and item lines of the credit memos of the types in CREDIT_NOTE_MEMO_TYPES, except a credit
    memo that a customer ledger entry names as its external document."""
    s = credit_lines[credit_lines["type"].isin({GL_LINE_TYPE, ITEM_LINE_TYPE})].merge(
        credit_headers.rename(columns={"type": "header_type"}), on="document_no", how="inner")
    s = s[s["header_type"].isin(CREDIT_NOTE_MEMO_TYPES) & ~s["document_no"].isin(set(ledger["external_document_no"].dropna()))].copy()
    posted = pd.to_datetime(s["posting_date"]).dt.date
    s["date"] = posted
    s["credit_month"] = [credit_month(d, p) for d, p in zip(s["description"], posted)]
    s["item_no"] = s["no"].where(s["type"] == ITEM_LINE_TYPE)
    s["account_no"] = s["no"].where(s["type"] == GL_LINE_TYPE)
    s["commercial_credit"] = (s["type"] == GL_LINE_TYPE) & s["no"].isin(CREDIT_NOTE_ACCOUNTS)
    s["expired_product"] = s["description"].map(lambda d: EXPIRED_PRODUCT_WORD in text(d).lower())
    kinds = [credit_kind(d) for d in s["description"]]
    s["credit_kind_id"] = [k for k, _ in kinds]
    s["credit_kind"] = [n for _, n in kinds]
    s["description"] = s["description"].map(lambda d: text(d).strip())
    s["customer_no"] = s["sell_to_customer_no"]
    s["line_no"] = s["line_no"].astype("int64")
    return s[CREDIT_NOTE_FIELDS].sort_values(["date", "document_no", "line_no"], kind="mergesort").reset_index(drop=True)


BALANCE_FIELDS = ["balance_date", "is_current", "customer_no", "balance", "balance_0_30_days", "balance_31_60_days",
                  "balance_61_90_days", "balance_over_90_days", "balance_in_credit"]
BALANCE_SCHEMA = pa.schema([("balance_date", pa.date32()), ("is_current", pa.bool_()), ("customer_no", pa.string())]
                           + [(f, pa.float64()) for f in BALANCE_FIELDS[3:]])
# The age bands of the balance: the first and the last day of age since the posting date of the open entry; None: no last day
AGE_BANDS = [("balance_0_30_days", 0, 30), ("balance_31_60_days", 31, 60), ("balance_61_90_days", 61, 90),
             ("balance_over_90_days", 91, None)]
AGED_FIELDS = [name for name, _, _ in AGE_BANDS] + ["balance_in_credit"]


def balance_at(detailed, day):
    """The customer balances as at the end of day: the detailed customer ledger entries posted up to day, summed per customer as Business
    Central sums a balance, and split by the age of what is open: the remaining amount of each customer ledger entry ages from the
    posting date of the entry; a customer's payments and credits that Business Central leaves unapplied settle the customer's oldest
    open amounts first; what the payments and credits exceed is the balance in credit. The bands and the balance in credit sum to the
    balance; a customer without a balance (to the cent) is left out."""
    s = detailed[detailed["posting_date"] <= day]
    entries = s.groupby(["customer_no", "cust_ledger_entry_no", "entry_posting_date"], as_index=False)["amount_lcy"].sum()
    entries = entries[entries["amount_lcy"].round(2) != 0]
    unapplied = -entries.loc[entries["amount_lcy"] < 0].groupby("customer_no")["amount_lcy"].sum()
    owed = entries[entries["amount_lcy"] > 0].sort_values(["customer_no", "entry_posting_date", "cust_ledger_entry_no"],
                                                           kind="mergesort").copy()
    paid = owed["customer_no"].map(unapplied).fillna(0.0)
    running = owed.groupby("customer_no")["amount_lcy"].cumsum()
    owed["open"] = (running - paid).clip(lower=0.0).clip(upper=owed["amount_lcy"])
    age = (pd.Timestamp(day) - pd.to_datetime(owed["entry_posting_date"])).dt.days
    for name, first, last in AGE_BANDS:
        owed[name] = owed["open"].where((age >= first) & ((age <= last) if last is not None else True), 0.0)
    out = s.groupby("customer_no", as_index=False)["amount_lcy"].sum().rename(columns={"amount_lcy": "balance"})
    out = out[out["balance"].round(2) != 0]
    out = out.merge(owed.groupby("customer_no", as_index=False)[[n for n, _, _ in AGE_BANDS]].sum(), on="customer_no", how="left")
    out["balance_in_credit"] = out["balance"].where(out["balance"] < 0, 0.0)
    out = out.fillna(0.0)
    out["balance_date"] = day
    return out


def build_balance(detailed, ledger, today):
    """The gold customer balances at every month end from the first posting up to the last month end before today, and as at today
    (is_current), with the balance by the age of its open entries."""
    s = detailed.copy()
    s["posting_date"] = pd.to_datetime(s["posting_date"]).dt.date
    posted = dict(zip(ledger["entry_no"], pd.to_datetime(ledger["posting_date"]).dt.date))
    s["entry_posting_date"] = s["cust_ledger_entry_no"].map(posted)
    first = min(s["posting_date"])
    ends = [d.date() for d in pd.date_range(first, today, freq=pd.offsets.MonthEnd()) if d.date() < today]
    parts = [balance_at(s, day).assign(is_current=current) for day, current in [(d, False) for d in ends] + [(today, True)]]
    out = pd.concat(parts, ignore_index=True)
    return out[BALANCE_FIELDS].sort_values(["balance_date", "customer_no"], kind="mergesort").reset_index(drop=True)


# The receivable movements: every customer ledger entry with its amount, VAT included, and its kind
MOVEMENT_FIELDS = ["date", "customer_no", "document_no", "kind", "amount"]
MOVEMENT_SCHEMA = pa.schema([("date", pa.date32()), ("customer_no", pa.string()), ("document_no", pa.string()),
                             ("kind", pa.string()), ("amount", pa.float64())])
# Business Central codes of a customer ledger entry: the document types; the balancing account type of a general ledger account
LEDGER_INVOICE_TYPE, LEDGER_CREDIT_MEMO_TYPE, LEDGER_REFUND_TYPE, LEDGER_BLANK_TYPE = 2, 3, 6, 0
GL_ACCOUNT_BALANCE_TYPE = 0


def build_receivable_movement(ledger, detailed):
    """The gold receivable movements: one row per customer ledger entry with the amount of its initial detailed entry, VAT included,
    plus where it raises the balance and minus where it lowers it, and its kind: Invoice, Credit memo, Payment (a receipt as
    dbo.payment takes it), Refund, Journal (a general journal entry against a general ledger account, such as an opening balance or a
    correction), or Other."""
    initial = detailed[detailed["entry_type"] == INITIAL_ENTRY_TYPE][["cust_ledger_entry_no", "amount_lcy"]]
    s = ledger.merge(initial, left_on="entry_no", right_on="cust_ledger_entry_no", how="inner")
    kind = pd.Series("Other", index=s.index)
    kind[(s["document_type"] == LEDGER_BLANK_TYPE) & (s["bal_account_type"] == GL_ACCOUNT_BALANCE_TYPE)] = "Journal"
    kind[(s["bal_account_type"] == BANK_ACCOUNT_BALANCE_TYPE) & s["document_type"].isin(RECEIPT_DOCUMENT_TYPES)] = "Payment"
    kind[s["document_type"] == LEDGER_INVOICE_TYPE] = "Invoice"
    kind[s["document_type"] == LEDGER_CREDIT_MEMO_TYPE] = "Credit memo"
    kind[s["document_type"] == LEDGER_REFUND_TYPE] = "Refund"
    out = pd.DataFrame({"date": pd.to_datetime(s["posting_date"]).dt.date, "customer_no": s["customer_no"],
                        "document_no": s["document_no"], "kind": kind, "amount": s["amount_lcy"]})
    return out[MOVEMENT_FIELDS].sort_values(["date", "customer_no", "document_no"], kind="mergesort").reset_index(drop=True)


def roll_forward_gaps(balance, movement):
    """The customer balances that the movements do not explain: for each customer and each balance date, the balance of the previous
    balance date plus the movements after it up to the date, against the balance; a customer without a balance row has a zero balance.
    Returns the customer and date of each difference of a cent or more."""
    dates = sorted(balance["balance_date"].unique())
    customers = sorted(set(balance["customer_no"]) | set(movement["customer_no"]))
    grid = pd.MultiIndex.from_product([dates, customers], names=["balance_date", "customer_no"])
    bal = balance.set_index(["balance_date", "customer_no"])["balance"].reindex(grid, fill_value=0.0)
    bucket = movement["date"].map(lambda d: dates[bisect.bisect_left(dates, d)] if d <= dates[-1] else None)
    moved = movement.assign(balance_date=bucket).dropna(subset=["balance_date"]).groupby(
        ["balance_date", "customer_no"])["amount"].sum().reindex(grid, fill_value=0.0)
    expected = bal.groupby(level="customer_no").shift(1, fill_value=0.0) + moved
    gaps = (bal - expected).round(2)
    return gaps[gaps != 0]


# The share of the current gold rows that a new gold table must reach; below it, or with no rows, the run writes nothing.
MIN_ROW_SHARE = 0.9
# Short tables: a few removed rows are a large share of the rows, such as a write-off of expired lots, so only an empty table fails
NO_SHARE_CHECK = {"security", "store_stock_lot"}


def row_check(new_rows, current_rows, min_share=MIN_ROW_SHARE):
    """The problems of a load: a table with no rows, or with fewer than min_share of the rows of the current gold table.
    new_rows and current_rows map each table name to its row count; a table missing from current_rows is new and passes."""
    problems = []
    for name, rows in new_rows.items():
        current = current_rows.get(name)
        if rows == 0:
            problems.append(f"{name}: 0 rows, current gold has {current}")
        elif current and name not in NO_SHARE_CHECK and rows < min_share * current:
            problems.append(f"{name}: {rows} rows, current gold has {current} (below {min_share:.0%})")
    return problems


# The tables checked month by month as well: the columns of the group and the column of the day
MONTH_CHECK = {"sell_out": (["distributor"], "date"), "stock": (["distributor"], "month_end"), "sell_in": ([], "date")}
LEAST_MONTH_ROWS = 5  # a month with fewer rows holds only days written by mistake


def month_rows(frame, columns, day):
    """The rows of each group and month."""
    dated = frame[frame[day].notna()]
    month = pd.to_datetime(dated[day]).dt.strftime("%Y-%m")
    return dated.groupby([dated[c] for c in columns] + [month.rename("month")]).size().to_dict()


def month_check(new, current, min_share=MIN_ROW_SHARE):
    """The problems of a load by group and month: a month that gold holds and that falls below min_share of its rows."""
    return [f"{name} {' '.join(key) if isinstance(key, tuple) else key}: {new[name].get(key, 0)} rows, current gold has {rows}"
            for name in current for key, rows in sorted(current[name].items())
            if rows >= LEAST_MONTH_ROWS and new[name].get(key, 0) < min_share * rows]


# Data errors: what Contoso or a distributor corrects, one row per thing to correct, open until a load no longer finds the error
ERROR_TYPE_FIELDS = ["error_type_id", "kind", "name", "corrected_by"]
ERROR_TYPE_SCHEMA = pa.schema([("error_type_id", pa.int64())] + [(f, pa.string()) for f in ERROR_TYPE_FIELDS[1:]])
DATA_ERROR_SCHEMA = pa.schema([
    ("error_id", pa.string()), ("error_type_id", pa.int64()), ("distributor", pa.string()), ("status", pa.string()),
    ("first_seen", pa.timestamp("us", tz="UTC")), ("last_seen", pa.timestamp("us", tz="UTC")), ("resolved_at", pa.timestamp("us", tz="UTC")),
    ("first_date", pa.date32()), ("last_date", pa.date32()), ("file_name", pa.string()), ("row_number", pa.int64()),
    ("product_code", pa.string()), ("product_name", pa.string()), ("tax_no", pa.int64()), ("correct_tax_no", pa.int64()),
    ("client_code", pa.string()), ("client_name", pa.string()), ("place_id", pa.int64()), ("rows", pa.int64()), ("packs", pa.float64()),
])
ERROR_ROW = ["distributor", "file_name", "row_number"]


def whole(value):
    return int(value) if pd.notna(value) else None


def error_entry(type_id, key, rows, day="date", packs="quantity", **values):
    """One data error from its rows: the key names the thing to correct and stays the same from load to load; the file and the row are
    those of the latest row."""
    days = rows[day].dropna()
    last = rows.sort_values([day, "file_name", "row_number"], kind="mergesort", na_position="first").iloc[-1]
    return {"error_id": hashlib.sha256("|".join(str(k) for k in (type_id, *key)).encode()).hexdigest(), "error_type_id": type_id,
            "distributor": last["distributor"], "first_date": min(days) if len(days) else None, "last_date": max(days) if len(days) else None,
            "file_name": last["file_name"], "row_number": whole(last["row_number"]), "rows": len(rows), "packs": float(rows[packs].sum()),
            **values}


def file_errors(sell_out, today):
    """The months on one day and the calculated lines, from the counted rows of the silver sell-out."""
    s = sell_out[sell_out["excluded_reason"].isna() & (sell_out["blocking"] != True) & (sell_out["distributor"] != "Proseware")
                 & sell_out["date"].notna()]
    s = s.assign(month=[d.replace(day=1) for d in s["date"]])
    out = []
    for (distributor, month), rows in s.groupby(["distributor", "month"]):
        if month < today.replace(day=1) and len(rows) >= ONE_DAY_MONTH_ROWS and rows["date"].nunique() == 1:
            out.append(error_entry(1, (distributor, month), rows))
    blank = [not (text(c).strip() or text(d).strip()) for c, d in zip(s["product_code"], s["document_no"])]
    part = (s["quantity"] - s["quantity"].round()).abs() > 1e-4
    for (distributor, month), rows in s[pd.Series(blank, index=s.index, dtype=bool) & s["tax_no"].isna() & part].groupby(["distributor", "month"]):
        out.append(error_entry(2, (distributor, month), rows))
    return out


def product_errors(gold, stock):
    """The sold products whose code belongs to another item than the product name, and the products that no rule recognizes, with the
    packs sold plus the packs of the latest stock count: each count holds the whole stock, so the counts never add up."""
    s = gold[(gold["distributor"] != "Proseware") & gold["item_no"].notna()]
    s = s.assign(name_key=s["product_name"].map(name_key))
    s = s[s["name_key"] != ""]
    counts = s.groupby(["distributor", "name_key", "item_no"]).size().rename("n").reset_index()
    counts["share"] = counts["n"] / counts.groupby(["distributor", "name_key"])["n"].transform("sum")
    usual = counts[(counts["n"] >= USUAL_ITEM_ROWS) & (counts["share"] >= USUAL_ITEM_SHARE)]
    usual = {(d, k): i for d, k, i in zip(usual["distributor"], usual["name_key"], usual["item_no"])}
    wrong = s[pd.Series([usual.get((d, k), i) != i for d, k, i in zip(s["distributor"], s["name_key"], s["item_no"])], index=s.index, dtype=bool)]
    out = [error_entry(3, (d, k, i, day), rows, product_code=text(rows["product_code"].iloc[0]) or None, product_name=rows["product_name"].iloc[0])
           for (d, k, i, day), rows in wrong.groupby(["distributor", "name_key", "item_no", "date"])]

    fields = ["distributor", "date", "item_no", "product_code", "product_name", "quantity", "file_name", "row_number"]
    both = pd.concat([gold[fields].assign(counted=False),
                      stock.rename(columns={"count_date": "date", "packs": "quantity"})[fields].assign(counted=True)], ignore_index=True)
    both = both[both["item_no"].isna()]
    both = both.assign(product=[whole_number_text(c) or name_key(n) for c, n in zip(both["product_code"], both["product_name"])])
    for (distributor, product), rows in both[both["product"] != ""].groupby(["distributor", "product"]):
        if (rows["quantity"].fillna(0) != 0).any():  # a product that no row counts needs no correction
            latest = max(rows.loc[rows["counted"], "date"].dropna(), default=None)
            rows = rows.assign(packs=rows["quantity"].where(~rows["counted"] | (rows["date"] == latest), 0.0))
            out.append(error_entry(7, (distributor, product), rows, packs="packs", product_code=text(rows["product_code"].iloc[-1]) or None,
                                   product_name=rows["product_name"].iloc[-1]))
    return out


def retailer_errors(gold, sell_out, retailer, tax_no_cells, tax_no_correction):
    """The wrong retailer numbers that Contoso's list corrects, the numbers that the retailer list lacks and the retailers without a
    number. tax_no_cells holds the number of each row as the file writes it."""
    codes = sell_out[ERROR_ROW + ["client_code"]].drop_duplicates(ERROR_ROW)
    s = gold[gold["distributor"] != "Proseware"].merge(codes, on=ERROR_ROW, how="left")
    c = tax_no_correction[tax_no_correction["excluded_reason"].isna() & (tax_no_correction["blocking"] != True)]
    correct = {int(w): int(r) for w, r in zip(c["wrong_tax_no"], c["correct_tax_no"]) if pd.notna(w) and pd.notna(r) and w != r}
    written = tax_no_cells.assign(wrong=[tax_no_digits(re.sub(r"\.0?$", "", text(v).strip())) for v in tax_no_cells["value"]])
    written = written[written["wrong"].isin(correct)].drop_duplicates(ERROR_ROW)
    out = []
    for (distributor, number), rows in s.merge(written[ERROR_ROW + ["wrong"]], on=ERROR_ROW).groupby(["distributor", "wrong"]):
        out.append(error_entry(4, (distributor, int(number)), rows, tax_no=int(number), correct_tax_no=correct[int(number)]))

    s = s[[pd.notna(d) and d >= MISSING_RETAILER_FROM for d in s["date"]]]

    def client(rows):
        named = {f: next((v for v in reversed(rows[f].tolist()) if text(v).strip()), None) for f in ("client_code", "client_name")}
        return {**named, "place_id": whole(next((p for p in reversed(rows["place_id"].tolist()) if pd.notna(p)), None))}

    for number, rows in s[s["tax_no"].notna() & ~s["tax_no"].isin(set(retailer["tax_no"]))].groupby("tax_no"):
        out.append(error_entry(5, (int(number),), rows, tax_no=int(number), **client(rows)))
    bare = s[s["tax_no"].isna()]
    bare = bare.assign(client=[name_key(n) or text(k).strip() for n, k in zip(bare["client_name"], bare["client_code"])],
                       town=[whole(p) for p in bare["place_id"]])
    for (distributor, name, town), rows in bare[bare["client"] != ""].groupby(["distributor", "client", bare["town"].fillna(-1)]):
        out.append(error_entry(6, (distributor, name, int(town)), rows, **client(rows)))
    return out


def track_errors(found, earlier, now):
    """The found errors as open, from the first load that found them, and the earlier errors that no longer appear as resolved. An error
    that comes back after its correction opens again as new."""
    held = {row["error_id"]: row for row in earlier}
    out = []
    for row in found:
        before = held.pop(row["error_id"], None)
        first = before["first_seen"] if before is not None and before["status"] == "open" else now
        out.append({**row, "status": "open", "first_seen": first, "last_seen": now, "resolved_at": None})
    out += [{**row, "status": "resolved", "resolved_at": now} if row["status"] == "open" else row for row in held.values()]
    return sorted(out, key=lambda r: (r["status"], r["error_type_id"], -r["packs"], r["error_id"]))

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# RUN: read silver, build, overwrite gold, report
# The Business Central tables that more than one gold table reads: one read each, and every gold table takes its own columns
SALES_LINE_COLUMNS = ["document_no", "line_no", "posting_date", "sell_to_customer_no", "type", "no", "quantity", "unit_price", "amount",
                      "vat_percent"]
SALES_HEADER_COLUMNS = ["document_no", "type", "prices_including_vat"]
items = read("business_central", "item", ["item_no", "description", "product_family", "inventory_posting_group", "vat_prod_posting_group",
                                 "unit_price", "unit_cost", "profit_percent"])
invoice_lines = read("business_central", "sales_invoice_line", SALES_LINE_COLUMNS)
invoice_headers = read("business_central", "sales_invoice_header", SALES_HEADER_COLUMNS)
memo_lines = read("business_central", "sales_cr_memo_line", SALES_LINE_COLUMNS + ["description"])
memo_headers = read("business_central", "sales_cr_memo_header", SALES_HEADER_COLUMNS + ["applies_to_doc_type", "applies_to_doc_no"])
silver = {
    "sell_out": read("sharepoint", "sell_out", ["distributor", "period", "date", "product_code", "product_name", "quantity", "place_id",
                                                 "client_code", "client_name", "tax_no", "document_no", "file_name", "row_number",
                                                 "excluded_reason", "blocking"]),
    "tailspin_buyer": read("sharepoint", "tailspin_buyer", ["client_name", "place_id", "tax_no", "excluded_reason", "blocking"]),
    "items": items[["item_no", "unit_price"]],
    "lines": invoice_lines[["document_no", "posting_date", "sell_to_customer_no", "type", "no", "quantity", "unit_price", "vat_percent"]],
    "headers": invoice_headers[["document_no", "prices_including_vat"]],
    "credit_lines": memo_lines[["document_no", "type", "no", "quantity", "unit_price"]],
    "credit_headers": memo_headers[["document_no", "type", "applies_to_doc_type", "applies_to_doc_no"]],
    "issues": read("wholesale_erp", "goods_issue", ["id", "partner_id", "document_type_id", "document_date"]),
    "issue_lines": read("wholesale_erp", "goods_issue_line", ["goods_issue_id", "item_id", "quantity", "selling_price", "vat_percent"]),
}
stock_silver = read("sharepoint", "stock", ["distributor", "count_date", "product_code", "product_name", "packs", "lot", "expiry_date",
                                           "file_name", "row_number", "excluded_reason", "blocking"])
gold = build_sell_out(**silver, today=dt.datetime.now(dt.timezone.utc).date())
plan_silver = read("sharepoint", "plan", ["item_no", "month", "place_id", "distributor", "plan_quantity", "plan_value",
                                          "fieldrep_plan_quantity", "fieldrep_plan_value", "file_name", "row_number", "excluded_reason", "blocking"])
stock = build_stock(stock_silver, silver["items"], silver["sell_out"])
promotion_silver = read("sharepoint", "promotion", ["item_no", "start_date", "end_date", "quantity_step", "discount", "tax_no",
                                                    "file_name", "row_number", "excluded_reason", "blocking"])
customs_silver = read("sharepoint", "customs_import", [f for f in CUSTOMS_FIELDS if f not in ("market_family", "class_group")]
                      + ["excluded_reason", "blocking"])
plan = build_plan(plan_silver)
plan_day = build_plan_day(plan, plan_day_weights(PLAN_YEAR, PLAN_CLOSING_DAYS))
plan_gaps = plan_day_gaps(plan, plan_day)
if len(plan_gaps):
    raise RuntimeError(f"Daily plan failed, gold not written: {len(plan_gaps)} plan rows differ from the sum of their days, "
                       f"first {plan_gaps.head(5).to_dict()}")
promotion = build_promotion(promotion_silver)
security = build_security(read("sharepoint", "security", ["user", "culture", "role", "privilege", "file_name", "row_number", "excluded_reason", "blocking"]))
customs_import = build_customs_import(customs_silver)
item_ledger = read("business_central", "item_ledger_entry", ["item_no", "location_code", "quantity", "posting_date", "lot", "expiry_date",
                                                    "remaining_quantity", "open"])
store_stock = build_store_stock(item_ledger[["item_no", "location_code", "quantity", "posting_date"]],
                                items[["item_no", "unit_price", "unit_cost"]], dt.datetime.now(dt.timezone.utc).date())
# The day in the country, not in UTC: the load at midnight starts on the day before in UTC
store_stock_lot = build_store_stock_lot(item_ledger, items, pd.Timestamp.now("Europe/Berlin").date())  # example time zone
lot_gaps = store_stock_lot_gaps(store_stock, store_stock_lot)
if len(lot_gaps):
    raise RuntimeError(f"Stock by lot failed, gold not written: the lots of {len(lot_gaps)} items and stores differ from the stock of today, "
                       f"first {lot_gaps.head(5).to_dict()}")
item = build_item(items, read("business_central", "vat_posting_setup", ["vat_bus_posting_group", "vat_prod_posting_group", "vat_percent"]))
distributor = build_distributor()
customer = build_customer(read("business_central", "customer", ["customer_no", "name", "city", "customer_posting_group"]))
retailer = build_retailer(read("wholesale_erp", "partner", ["id", "description", "tax_number", "partner_type_id"]),
                          read("wholesale_erp", "partner_type", ["id", "description"]))
place = build_place(read("wholesale_erp", "place", ["id", "description"]))
date = build_date(CALENDAR_FIRST_YEAR, dt.datetime.now(dt.timezone.utc).year + 1)
sell_in = build_sell_in(invoice_lines, invoice_headers, memo_lines[SALES_LINE_COLUMNS], memo_headers[SALES_HEADER_COLUMNS],
                        read("business_central", "value_entry", ["document_no", "document_line_no", "document_type", "item_ledger_entry_type",
                                                        "cost_amount_actual"]))
ledger = read("business_central", "cust_ledger_entry", ["entry_no", "customer_no", "posting_date", "document_type", "document_no",
                                               "external_document_no", "bal_account_type", "reversed"])
detailed = read("business_central", "detailed_cust_ledg_entry", ["cust_ledger_entry_no", "customer_no", "entry_type", "amount_lcy",
                                                        "credit_amount_lcy", "posting_date"])
payment = build_payment(ledger, detailed)
credit_note = build_credit_note(memo_lines, memo_headers[SALES_HEADER_COLUMNS], ledger)
balance = build_balance(detailed, ledger, dt.datetime.now(dt.timezone.utc).date())
receivable_movement = build_receivable_movement(ledger, detailed)
gaps = roll_forward_gaps(balance, receivable_movement)
if len(gaps):
    raise RuntimeError(f"Roll-forward failed, gold not written: {len(gaps)} customer balances differ from the previous balance plus the "
                       f"movements, first {gaps.head(5).to_dict()}")
# One product, one item number: the facts take the main number, and the item dimension keeps the main number only
gold, stock, plan, plan_day, promotion, store_stock, store_stock_lot, sell_in, credit_note = (
    under_main_item(f) for f in (gold, stock, plan, plan_day, promotion, store_stock, store_stock_lot, sell_in, credit_note))
item = item[~item["item_no"].isin(TWIN_ITEM_CODE)]
# The lines of the field representatives, worked out once for the sell-out and the plan
gold, plan, plan_day = (with_fieldrep_place(f, plan, place) for f in (gold, plan, plan_day))
outputs = (("sell_out", gold, SCHEMA), ("stock", stock, STOCK_SCHEMA), ("plan", plan, PLAN_SCHEMA),
           ("plan_day", plan_day, PLAN_SCHEMA), ("promotion", promotion, PROMOTION_SCHEMA), ("security", security, SECURITY_SCHEMA),
           ("customs_import", customs_import, CUSTOMS_SCHEMA),
           ("store_stock", store_stock, STORE_STOCK_SCHEMA), ("store_stock_lot", store_stock_lot, STORE_STOCK_LOT_SCHEMA),
           ("item", item, ITEM_SCHEMA),
           ("distributor", distributor, DISTRIBUTOR_SCHEMA), ("customer", customer, CUSTOMER_SCHEMA),
           ("retailer", retailer, RETAILER_SCHEMA), ("place", place, PLACE_SCHEMA),
           ("date", date, DATE_SCHEMA), ("sell_in", sell_in, SELL_IN_SCHEMA),
           ("payment", payment, PAYMENT_SCHEMA), ("credit_note", credit_note, CREDIT_NOTE_SCHEMA),
           ("balance", balance, BALANCE_SCHEMA), ("receivable_movement", receivable_movement, MOVEMENT_SCHEMA))


def gold_rows(name):
    """The row count of the current gold table, or None when the table does not exist yet."""
    try:
        return DeltaTable(f"{ONELAKE}/{GOLD_ID}/Tables/dbo/{name}", storage_options=storage_options()).to_pyarrow_dataset().count_rows()
    except TableNotFoundError:  # every other error stops the run: a check that cannot read gold is no check
        return None


def gold_months(name):
    """The rows of each group and month of the current gold table; none when the table does not exist yet."""
    columns, day = MONTH_CHECK[name]
    try:
        table = DeltaTable(f"{ONELAKE}/{GOLD_ID}/Tables/dbo/{name}", storage_options=storage_options()).to_pyarrow_table(columns=columns + [day])
    except TableNotFoundError:
        return {}
    return month_rows(table.to_pandas(), columns, day)


# Check every table before writing any: a load with an empty or shrunken table writes nothing and fails the run
problems = row_check({name: len(frame) for name, frame, _ in outputs}, {name: gold_rows(name) for name, _, _ in outputs})
frames = {name: frame for name, frame, _ in outputs}
problems += month_check({name: month_rows(frames[name], *MONTH_CHECK[name]) for name in MONTH_CHECK}, {name: gold_months(name) for name in MONTH_CHECK})
if problems and not skip_row_check:
    raise RuntimeError("Row check failed, gold not written: " + "; ".join(problems))
print("row check:", "skipped by parameter" if skip_row_check else "passed", "| problems:", problems)
log_load("started")
for name, frame, schema in outputs:
    write_deltalake(f"{ONELAKE}/{GOLD_ID}/Tables/dbo/{name}", pa.Table.from_pandas(frame, schema=schema, preserve_index=False),
                    mode="overwrite", schema_mode="overwrite", storage_options=storage_options())

print(gold.groupby("distributor").agg(rows=("quantity", "size"), quantity=("quantity", "sum"), value=("value", "sum")).round(2))
print("rows", len(gold), "| without item", int(gold["item_no"].isna().sum()), "| without price", int(gold["unit_price"].isna().sum()),
      "| without place", int(gold["place_id"].isna().sum()))
print("credit memos that cancel an invoice line:", len(cancelling_credit_memos(silver["credit_headers"])))
print(stock.groupby(["distributor", "month_end"]).agg(rows=("packs", "size"), packs=("packs", "sum"), value=("value", "sum")).round(2))
print("stock rows", len(stock), "| without item", int(stock["item_no"].isna().sum()), "| without price", int(stock["unit_price"].isna().sum()))
print(plan.groupby("distributor", dropna=False).agg(rows=("item_no", "size"), plan_quantity=("plan_quantity", "sum"),
                                                    plan_value=("plan_value", "sum")).round(2))
print("plan rows", len(plan), "| without distributor", int(plan["distributor"].isna().sum()), "| without date",
      int(plan["date"].isna().sum()))
print("plan day rows", len(plan_day), "| days", plan_day["date"].nunique(), "| plan value", round(plan_day["plan_value"].sum(), 2),
      "| days add up to every plan row")
print("rows of the representatives: sell-out", int(gold["fieldrep_place_id"].notna().sum()), "| value",
      round(gold.loc[gold["fieldrep_place_id"].notna(), "value"].sum(), 2), "| plan day", int(plan_day["fieldrep_place_id"].notna().sum()),
      "| plan value", round(plan_day.loc[plan_day["fieldrep_place_id"].notna(), "plan_value"].sum(), 2))
print("promotion rows", len(promotion), "| quantity steps", promotion["quantity_step"].sum(), "| discounts", round(promotion["discount"].sum(), 4))
print(customs_import.groupby("year").agg(rows=("year", "size"), quantity=("quantity", "sum"), value=("total_value_import", "sum")).round(2))
print("customs rows", len(customs_import), "| manufacturers", customs_import["manufacturer_name"].nunique(), "| market families",
      customs_import["market_family"].nunique(), "| class groups", customs_import["class_group"].nunique())
print(store_stock[store_stock["is_current"]].groupby("location_code").agg(rows=("item_no", "size"), quantity=("quantity", "sum")))
print("stock by lot rows", len(store_stock_lot), "| without lot", int(store_stock_lot["lot"].isna().sum()), "| without expiry date",
      int(store_stock_lot["expiry_date"].isna().sum()), "| the lots add up to the stock of today")
print(store_stock_lot.groupby(["location_code", "expiry_band_no"]).agg(rows=("item_no", "size"), quantity=("quantity", "sum"),
                                                                       value=("stock_value", "sum")).round(2))
orphans = orphan_counts(
    {"sell_out": (gold, {"item_no": "item", "distributor": "distributor", "tax_no": "retailer", "place_id": "place", "date": "date"}),
     "stock": (stock, {"item_no": "item", "distributor": "distributor", "month_end": "date"}),
     "plan": (plan, {"item_no": "item", "distributor": "distributor", "place_id": "place", "date": "date"}),
     "plan_day": (plan_day, {"item_no": "item", "distributor": "distributor", "place_id": "place", "date": "date"}),
     "promotion": (promotion, {"start_date": "date", "end_date": "date"}),
     "store_stock": (store_stock, {"item_no": "item", "stock_date": "date"}),
     "store_stock_lot": (store_stock_lot, {"item_no": "item"}),
     "sell_in": (sell_in, {"item_no": "item", "customer_no": "customer", "distributor": "distributor", "date": "date"}),
     "payment": (payment, {"customer_no": "customer", "date": "date"}),
     "credit_note": (credit_note, {"customer_no": "customer", "item_no": "item", "date": "date", "credit_month": "date"}),
     "balance": (balance, {"customer_no": "customer", "balance_date": "date"}),
     "receivable_movement": (receivable_movement, {"date": "date"})},
    {"item": (item, "item_no"), "distributor": (distributor, "distributor"), "retailer": (retailer, "tax_no"), "place": (place, "place_id"),
     "customer": (customer, "customer_no"), "date": (date, "date")})
print("dimension rows: item", len(item), "| distributor", len(distributor), "| customer", len(customer), "| retailer", len(retailer),
      "| place", len(place), "| date", len(date))
print("fact rows with a key and no dimension row:", orphans or "none")
print("product familys of sold items to add to MARKET_FAMILY:", unlisted_families(item, sell_in) or "none")
print("payment rows", len(payment), "| amount", round(payment["amount"].sum(), 2), "| credit note rows", len(credit_note), "| amount",
      round(credit_note["amount"].sum(), 2), "| balance rows", len(balance), "| dates", balance["balance_date"].nunique(),
      "| balance today", round(balance.loc[balance["is_current"], "balance"].sum(), 2), "| by age today",
      balance.loc[balance["is_current"], AGED_FIELDS].sum().round(2).to_dict())
print("receivable movements", len(receivable_movement), "| by kind", receivable_movement.groupby("kind")["amount"].sum().round(2).to_dict(),
      "| roll-forward: every balance date explained")
print(sell_in.groupby("document_type").agg(rows=("quantity", "size"), quantity=("quantity", "sum"), net_amount=("net_amount", "sum"),
                                           cost_amount=("cost_amount", "sum")).round(2))
print("store stock rows", len(store_stock), "| month ends", store_stock.loc[~store_stock["is_current"], "stock_date"].nunique(),
      "| seconds", round(time.perf_counter() - STARTED, 1))


# The data errors of Contoso in the schema quality. The tables keep the day an error was first seen, which no source holds: a table that
# exists and does not answer stops this part, so the history never starts again from nothing. A failure here leaves both tables as they
# are, lets the load and the refresh go on, and fails the run at the end.
def build_data_error():
    path = f"{ONELAKE}/{GOLD_ID}/Tables/quality"
    try:
        earlier = DeltaTable(f"{path}/data_error", storage_options=storage_options()).to_pyarrow_table().to_pylist()
    except TableNotFoundError:
        earlier = []
    cells = DeltaTable(f"{ONELAKE}/{SILVER_ID}/Tables/sharepoint/cell", storage_options=storage_options()).to_pyarrow_table(
        columns=ERROR_ROW + ["value"], filters=[("feed", "=", "sell_out"), ("field", "=", "tax_no")]).to_pandas()
    corrections = read("sharepoint", "tax_no_correction", ["wrong_tax_no", "correct_tax_no", "excluded_reason", "blocking"])
    found = (file_errors(silver["sell_out"], RUN_TIME.date()) + product_errors(gold, stock)
             + retailer_errors(gold, silver["sell_out"], retailer, cells, corrections))
    errors = track_errors(found, earlier, RUN_TIME)
    types = pa.Table.from_pylist([dict(zip(ERROR_TYPE_FIELDS, r)) for r in ERROR_TYPE], schema=ERROR_TYPE_SCHEMA)
    table = pa.Table.from_pylist([{f: r.get(f) for f in DATA_ERROR_SCHEMA.names} for r in errors], schema=DATA_ERROR_SCHEMA)
    for name, data in (("error_type", types), ("data_error", table)):
        write_deltalake(f"{path}/{name}", data, mode="overwrite", schema_mode="overwrite", storage_options=storage_options())
    return pd.DataFrame([{**r, "type": ERROR_TYPE[r["error_type_id"] - 1][3]} for r in errors], columns=["type", "status", "rows", "packs"])


quality_failure = None
quality_started = time.perf_counter()
try:
    print(build_data_error().groupby(["type", "status"]).agg(errors=("rows", "size"), rows=("rows", "sum"), packs=("packs", "sum")))
except Exception as failure:  # reported at the end of the run
    quality_failure = failure
print("data errors:", "FAILED, the tables stay as they were" if quality_failure else "written", "| seconds",
      round(time.perf_counter() - quality_started, 1))

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Phase 7: once gold is written, the SQL analytics endpoints of silver and gold catch up with this run, then the semantic model refreshes
import requests

REPORT_WORKSPACE_ID = variables.report_workspace_id
SEMANTIC_MODEL_ID = variables.semantic_model_id


REFRESH_TIMEOUT_SECONDS = 10 * 60
METADATA_TIMEOUT_SECONDS = 3 * 60
POLL_SECONDS = 15


def call(method, url, audience, **kwargs):
    headers = {"Authorization": f"Bearer {notebookutils.credentials.getToken(audience)}"}
    response = requests.request(method, url, headers=headers, timeout=60, **kwargs)
    response.raise_for_status()
    return response


def refresh_sql_endpoint(lakehouse_id):
    """Brings the SQL analytics endpoint of the lakehouse up to date and fails the run when a table does not sync."""
    api = f"https://api.fabric.microsoft.com/v1/fabric/{WORKSPACE_ID}"
    lakehouse = call("GET", f"{api}/lakehouses/{lakehouse_id}", "pbi").json()
    endpoint_id = lakehouse["properties"]["sqlEndpointProperties"]["id"]
    response = call("POST", f"{api}/sqlEndpoints/{endpoint_id}/refreshMetadata", "pbi", json={})
    if response.status_code == 202:
        operation = response.headers["Location"]
        deadline = time.monotonic() + METADATA_TIMEOUT_SECONDS
        while True:
            if time.monotonic() >= deadline:
                raise RuntimeError(f"SQL endpoint of {lakehouse['displayName']}: refresh did not end within "
                                   f"{METADATA_TIMEOUT_SECONDS // 60} minutes")
            time.sleep(int(response.headers.get("Retry-After", 5)))
            response = call("GET", operation, "pbi")
            state = response.json().get("status")
            if state == "Succeeded":
                response = call("GET", f"{operation}/result", "pbi")
                break
            if state in ("Failed", "Cancelled"):
                raise RuntimeError(f"SQL endpoint of {lakehouse['displayName']}: refresh {state}")
    tables = response.json().get("value", [])
    failed = [t["tableName"] for t in tables if t.get("status") == "Failure"]
    print(f"SQL endpoint of {lakehouse['displayName']}: tables {len(tables)} | failed {failed or 'none'}")
    if failed:
        raise RuntimeError(f"SQL endpoint of {lakehouse['displayName']}: tables not synced: {', '.join(failed)}")


def refresh_entry(history, request_id, started_after):
    """The refresh history entry of this run: the entry with the request id of the refresh call, or else the newest
    refresh through the API that started at or after started_after; None while Power BI lists no such entry yet."""
    entries = history.get("value", [])
    for entry in entries:
        if request_id and entry.get("requestId") == request_id:
            return entry
    for entry in entries:
        if entry.get("refreshType") == "ViaApi" and entry.get("startTime", "") >= started_after:
            return entry
    return None


def wait_for_refresh(read_history, request_id, started_after, sleep, clock,
                     timeout=REFRESH_TIMEOUT_SECONDS, poll=POLL_SECONDS):
    """Waits until the refresh of this run ends: returns the entry when Power BI reports Completed, and raises when
    Power BI reports Failed or Disabled, or when the refresh does not end within the timeout."""
    deadline = clock() + timeout
    while True:
        entry = refresh_entry(read_history(), request_id, started_after)
        status = entry.get("status") if entry else None
        if status == "Completed":
            return entry
        if status in ("Failed", "Disabled"):
            raise RuntimeError(f"semantic model refresh {status}: {entry.get('serviceExceptionJson') or 'no error code'}")
        if clock() >= deadline:
            raise RuntimeError(f"semantic model refresh did not end within {timeout // 60} minutes "
                               f"(last status: {status or 'not listed yet'})")
        sleep(poll)


# Gold is complete: the completed row goes in, and load_log is compacted, before the endpoints catch up with this run
log_load("completed")
DeltaTable(LOAD_LOG, storage_options=storage_options()).optimize.compact()

for lakehouse_id in (SILVER_ID, GOLD_ID):
    refresh_sql_endpoint(lakehouse_id)

# The semantic model refreshes from the gold of this run, and the run waits for the end of the refresh:
# a failed refresh fails the run, so the failure notifications of the schedule reach the builders
if REPORT_WORKSPACE_ID and SEMANTIC_MODEL_ID:
    model = f"https://api.powerbi.com/v1.0/myorg/groups/{REPORT_WORKSPACE_ID}/datasets/{SEMANTIC_MODEL_ID}"
    started_after = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%S")
    response = call("POST", f"{model}/refreshes", "pbi", json={"notifyOption": "MailOnFailure"})
    entry = wait_for_refresh(lambda: call("GET", f"{model}/refreshes?$top=5", "pbi").json(),
                             response.headers.get("x-ms-request-id"), started_after, time.sleep, time.monotonic)
    print(f"semantic model refresh {entry['status']}: {entry.get('startTime')} to {entry.get('endTime')}")
else:
    print("no semantic model to refresh in this stage")

# The figures are loaded; a failure of the data errors still reaches the builders
if quality_failure is not None:
    raise RuntimeError("data errors not written, every other table is") from quality_failure

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }
