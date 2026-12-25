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

# # notebook_silver_sharepoint
# Builds the silver layer of the SharePoint files from the copies that `notebook_bronze_sharepoint` keeps in bronze, and of the file of the feed `security`
# under the bronze folder `Files/security`, and writes these tables to the silver schema `sharepoint`:
# - `cell`: every cell of a mapped column, as text, with file, sheet, row and column; always the original value.
# - `sell_out`: one row per sheet row of every file read, typed, with `excluded_reason`, `issue`, `blocking` and `corrections` instead of a deletion or a guess; `tax_no` is a number with Contoso's corrections, and `place_id` is the wholesale-ERP place of the city, from the list CITY_PLACE.
# - one table per list feed, such as `tax_no_correction`, `tailspin_buyer`, `plan`, `promotion`, `customs_import` and `security`: one row per sheet row, each field typed as the feed defines, with the same trace columns as `sell_out`; `customs_import` holds one name for each manufacturer, from the list MANUFACTURER_NAME, `tailspin_buyer` holds the wholesale-ERP place of the city in `place_id`, and `plan` holds one name for each distributor.
# - `stock`: the distributors' stock counts, one row per sheet row of every stock file read, with the distributor, the count date and where the count date comes from.
# - `issue`: the exception list with its history; a blocking issue keeps its row out of the gold layer until a corrected file or a recorded correction resolves it.
# - `file_log`: one row per listed file of this run, with the decision, the outcome, the checks and the time; written after the data it describes.
# - `run_log`: one row per run, appended, with the time of each phase.
# The run works in phases: setup, inventory, plan, fetch and parse in parallel, compare, write, outcome.
# The plan reads only the new and changed files: an unchanged file keeps the rows that silver holds, and a run without a new or changed file writes only `run_log`.
# Each day of the sell-out counts from one file: the monthly file first, then the running files ("Week"). The days in the file give the month, and the file name is only a hint.
# A month of the sell-out or of the stock that shrinks stops the run before the first write; `skip_month_check` in the parameters cell accepts a confirmed drop for one run.
# The table `file_version` of bronze names the copy to read of each file; a file that SharePoint no longer holds is not read.
# Files are read straight from OneLake into memory, four at a time, with retry on throttling; each file is parsed as soon as its bytes arrive.
# The reader takes no total and no sum from a file, and never guesses: a sheet, a header or a value the rules cannot read fails the file or carries an issue.
# A file that fails keeps the rows of its last good read, marked `carried_over`, or gives way to the next file of the month, and the run ends with an error.
# The workspace and the Lakehouses come from the Variable library `variables`.


# PARAMETERS CELL ********************

# For one run: accept a confirmed drop of a month, and read every file again.
skip_month_check = False
read_every_file = False

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

import calendar
import datetime as dt
import csv
import difflib
import hashlib
import io
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import Counter
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager

CODE_START = time.perf_counter()
TIMINGS = {}


@contextmanager
def timed(phase):
    """Adds the wall time of the block to TIMINGS[phase]."""
    started = time.perf_counter()
    try:
        yield
    finally:
        TIMINGS[phase] = TIMINGS.get(phase, 0.0) + time.perf_counter() - started


with timed("import"):
    import openpyxl
    import pyarrow as pa
    import pyarrow.compute as pc
    from deltalake import DeltaTable, write_deltalake
    from deltalake.exceptions import TableNotFoundError

    import notebookutils

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Phase 0, setup: the ids of this stage from the Variable library of this workspace, and the storage token
with timed("setup"):
    variables = notebookutils.variableLibrary.getLibrary("variables")
    WORKSPACE_ID = variables.workspace_id
    BRONZE_ID = variables.bronze_lakehouse_id
    SILVER_ID = variables.silver_lakehouse_id

    SOURCE_LIST_ROOT = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com/{BRONZE_ID}/Files"
    FILE_VERSION = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com/{BRONZE_ID}/Tables/sharepoint/file_version"
    SOURCE_READ_ROOT = f"https://onelake.dfs.fabric.microsoft.com/{WORKSPACE_ID}/{BRONZE_ID}/Files"
    TARGET_ROOT = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com/{SILVER_ID}/Tables/sharepoint"

    class Token:
        """The storage token, shared by the download threads; refreshed once when OneLake answers 401."""

        def __init__(self):
            self.lock = threading.Lock()
            self.value = notebookutils.credentials.getToken("storage")
            self.refreshes = 0

        def refresh(self, stale):
            with self.lock:
                if self.value == stale:
                    self.value = notebookutils.credentials.getToken("storage")
                    self.refreshes += 1

    TOKEN = Token()

RUN_ID = str(uuid.uuid4())
RUN_TIME = dt.datetime.now(dt.timezone.utc)
HEADER_SEARCH_ROWS = 20
DOWNLOAD_THREADS = 4
DOWNLOAD_TIMEOUT = 60         # seconds per request
DOWNLOAD_ATTEMPTS = 4
BACKOFF_SECONDS = (2, 4, 8)   # waits between attempts when OneLake sends no Retry-After
RETRY_AFTER_CAP = 60
MIN_MONTH_SHARE = 0.9         # a month that silver holds must keep this share of its rows and of its quantity
READER = 3                    # raise by one with every change to the code that reads a workbook or chooses the days, so every file is read again


def storage_options():
    return {"bearer_token": TOKEN.value, "use_fabric_endpoint": "true"}

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# The feeds: one entry per distributor folder. Folder and column names are examples.
# "sheet": the sheet to read; when no sheet has that name, the one sheet whose header holds every required field.
# "fields": each silver field with the headers that name it in the files ("aliases") and whether a file must hold it;
#   a header matches case-insensitively, with runs of blanks as one blank and without a leading apostrophe.
FEEDS = [
    {
        "feed": "sell_out",
        "distributor": "Tailspin",
        "folder": "Tailspin",
        "sheet": "Export",
        "fields": {
            "date": {"aliases": ["Date"], "required": True},
            "product_name": {"aliases": ["Name"], "required": True},
            "quantity": {"aliases": ["Quantity"], "required": True},
            "product_code": {"aliases": ["Code"], "required": False},
            "city": {"aliases": ["City"], "required": False},
            "document_no": {"aliases": ["Transaction"], "required": False},
            "client_name": {"aliases": ["Buyer"], "required": False},
            "tax_no": {"aliases": ["Tax No"], "required": False},
        },
    },
    {
        "feed": "sell_out",
        "distributor": "Litware",
        "folder": "Litware",
        "sheet": "Report",
        "fields": {
            "date": {"aliases": ["Date"], "required": True},
            "product_name": {"aliases": ["Product"], "required": True},
            "quantity": {"aliases": ["Quantity"], "required": True},
            "product_code": {"aliases": ["Item"], "required": False},
            "city": {"aliases": ["City"], "required": False},
            "client_code": {"aliases": ["Code"], "required": False},
            "tax_no": {"aliases": ["Tax No"], "required": False},
        },
    },
    {
        "feed": "sell_out",
        "distributor": "Fabrikam",
        "folder": "Fabrikam",
        "sheet": "Sales",
        "total_labels": ["Grand Total"],  # a row with one of these labels in any cell is a total: never read
        "fields": {
            "date": {"aliases": ["Posting Date"], "required": True},
            "product_name": {"aliases": ["Item"], "required": True},
            "quantity": {"aliases": ["Sum of Quantity", "Quantity"], "required": True},
            "product_code": {"aliases": ["No"], "required": False},
            "city": {"aliases": ["City"], "required": False},
            "document_no": {"aliases": ["Document No_"], "required": False},
            "client_code": {"aliases": ["Client Code"], "required": False},
            "tax_no": {"aliases": ["Buyer Tax No", "Tax No"], "required": False},
        },
    },
    {
        "feed": "sell_out",
        "distributor": "Adatum",
        "folder": "Adatum",
        "sheet": "Export",
        "fields": {
            "date": {"aliases": ["Date"], "required": True},
            "product_name": {"aliases": ["Item Name", "Name"], "required": True},
            "quantity": {"aliases": ["Quantity"], "required": True},
            "product_code": {"aliases": ["Item Code", "Code"], "required": False},
            "city": {"aliases": ["City"], "required": False},
            "document_no": {"aliases": ["Invoice No", "Transaction"], "required": False},
            "client_name": {"aliases": ["Retailer Name", "Goods Buyer", "Buyer"], "required": False},
            "tax_no": {"aliases": ["Tax No"], "required": False},
        },
    },
    {
        # Proseware: one workbook a month as a grid, products down and cities across, quantities in the cells;
        # no date for each sale: the period of the file name dates every row
        "feed": "sell_out",
        "distributor": "Proseware",
        "folder": "Proseware",
        "sheet": "Data",
        "layout": "grid",
        "grid": {
            "row_field": "product_name",     # the first column
            "column_field": "city",          # the header cells after the first column
            "value_field": "quantity",       # the cells
            "min_header_texts": 3,           # the header row holds at least this many texts after the first column
            "total_labels": ["Grand Total", "Total"],  # a column or a row with one of these labels is a total: never read
        },
        "fields": {
            "product_name": {"aliases": [], "required": True},
            "quantity": {"aliases": [], "required": True},
            "city": {"aliases": [], "required": False},
        },
    },
    {
        # A stock feed: one subfolder a month holds the stock counts of several distributors; the date in the subfolder name gives
        # the period, a word of the file name gives the distributor, and the sheet is the one sheet whose header holds every required field.
        # A file name with a word of "not_read_words" is listed and not read, with the reason; a file name with no known word fails.
        # The count date comes from the sheet name, else the title rows above the header, else the file name, else the subfolder name.
        "feed": "stock",
        "distributor": None,
        "folder": "Depot Stock",
        "sheet": None,
        "layout": "stock",
        "table": "stock",
        "subfolders": True,
        "distributor_words": {"LITWARE": "Litware", "FABRIKAM": "Fabrikam", "ADATUM": "Adatum", "PROSEWARE": "Proseware", "TAILSPIN": "Tailspin"},
        "not_read_words": {
            "CONTOSO": ("Contoso", "Contoso stock: the same stock comes from the Business Central item ledger."),
        },
        "total_labels": ["Grand Total", "All suppliers"],  # a row with one of these labels as product code or name is a total: never read
        "supplier_labels": ["Supplier:"],                      # a row with one of these labels as product code or name names a supplier
        "fields": {
            "product_name": {"aliases": ["Product", "Description", "Name"], "required": True},
            "packs": {"aliases": ["Stock", "On Hand", "Available", "Quantity"], "required": True},
            "product_code": {"aliases": ["Item", "Item No.", "Item Code", "Code"], "required": False},
            "lot": {"aliases": ["Lot No.", "Batch"], "required": False},
            "expiry_date": {"aliases": ["Best Before"], "required": False},
        },
    },
    {
        # A list feed: a reference list that Contoso keeps, written to its own table; each field has a type: "text", "whole number",
        # "number" or "date"
        "feed": "tax_no_correction",
        "distributor": "Contoso",
        "folder": "TaxNoCorrections",
        "sheet": "TaxNo_Corrections",
        "layout": "list",
        "table": "tax_no_correction",
        "fields": {
            "wrong_tax_no": {"aliases": ["WrongTaxNo"], "required": True, "type": "whole number"},
            "correct_tax_no": {"aliases": ["CorrectTaxNo"], "required": True, "type": "whole number"},
            "client_name": {"aliases": ["Client"], "required": False, "type": "text"},
            "distributor": {"aliases": ["Source"], "required": False, "type": "text"},
        },
    },
    {
        # A list feed: the tax number that Contoso gives each buyer name of Tailspin's files in a town, one workbook
        "feed": "tailspin_buyer",
        "distributor": "Contoso",
        "folder": "TailspinTaxNo",
        "sheet": "TailspinTaxNo",
        "layout": "list",
        "table": "tailspin_buyer",
        "fields": {
            "client_name": {"aliases": ["Buyer"], "required": True, "type": "text"},
            "city": {"aliases": ["City"], "required": True, "type": "text"},
            "tax_no": {"aliases": ["Tax No"], "required": False, "type": "whole number"},
        },
    },
    {
        # A list feed: Contoso's distribution plan, one workbook; one row per item, place, distributor and month of the plan year.
        # The agent and representative columns hold names of people and are not read.
        "feed": "plan",
        "distributor": "Contoso",
        "folder": "Plan",
        "sheet": "Plan",
        "layout": "list",
        "table": "plan",
        "fields": {
            "item_no": {"aliases": ["Item Id"], "required": True, "type": "text"},
            "month": {"aliases": ["Month"], "required": True, "type": "whole number"},
            "place_id": {"aliases": ["Place Id"], "required": False, "type": "whole number"},
            "distributor": {"aliases": ["Depot"], "required": False, "type": "text"},
            "plan_quantity": {"aliases": ["Plan Quantity"], "required": False, "type": "number"},
            "plan_value": {"aliases": ["Plan Value"], "required": False, "type": "number"},
            "fieldrep_plan_quantity": {"aliases": ["Plan Quantity FieldRep"], "required": False, "type": "number"},
            "fieldrep_plan_value": {"aliases": ["Plan Value FieldRep"], "required": False, "type": "number"},
        },
    },
    {
        # A list feed: Contoso's promotions, one workbook per period; one row per item, period and quantity step.
        # An empty tax number means the promotion holds for every retailer.
        "feed": "promotion",
        "distributor": "Contoso",
        "folder": "Promotions",
        "sheet": "Data",
        "layout": "list",
        "table": "promotion",
        "fields": {
            "item_no": {"aliases": ["Id"], "required": True, "type": "text"},
            "start_date": {"aliases": ["Start Date"], "required": True, "type": "date"},
            "end_date": {"aliases": ["End Date"], "required": False, "type": "date"},
            "quantity_step": {"aliases": ["Quantity"], "required": False, "type": "number"},
            "discount": {"aliases": ["Discount"], "required": False, "type": "number"},
            "tax_no": {"aliases": ["Tax No"], "required": False, "type": "whole number"},
        },
    },
    {
        # A list feed: the customs import records of the national market, kept by Contoso, one workbook per year; the sheet name
        # changes, so the sheet is the one whose header holds the required fields; a later workbook renames some headings
        "feed": "customs_import",
        "distributor": "Contoso",
        "folder": "Customs",
        "sheet": None,
        "layout": "list",
        "table": "customs_import",
        "fields": {
            "year": {"aliases": ["Year"], "required": True, "type": "whole number"},
            "importer_name": {"aliases": ["Importer name"], "required": False, "type": "text"},
            "class_code": {"aliases": ["Class Code"], "required": False, "type": "text"},
            "material": {"aliases": ["Material"], "required": False, "type": "text"},
            "product_name": {"aliases": ["Product name"], "required": False, "type": "text"},
            "product_form": {"aliases": ["Product form name"], "required": False, "type": "text"},
            "variant": {"aliases": ["Variant"], "required": False, "type": "text"},
            "package_size": {"aliases": ["Package size"], "required": False, "type": "text"},
            "quantity": {"aliases": ["Quantity"], "required": False, "type": "number"},
            "import_price": {"aliases": ["Unit import price"], "required": False, "type": "number"},
            "total_value_import": {"aliases": ["Import value", "Value"], "required": False, "type": "number"},
            "manufacturer_name": {"aliases": ["Manufacturer name"], "required": False, "type": "text"},
            "origin_country": {"aliases": ["Country of origin"], "required": False, "type": "text"},
            "usage_group": {"aliases": ["Usage group"], "required": False, "type": "text"},
            "primary_segment": {"aliases": ["Primary segment"], "required": False, "type": "text"},
            "secondary_segment": {"aliases": ["Secondary segment"], "required": False, "type": "text"},
        },
    },
    {
        # A list feed outside SharePoint: the users of the report, one row per user and scope; a builder uploads the
        # CSV file (UTF-8, comma, header in row 1) to the folder Files/security of the bronze Lakehouse
        "feed": "security",
        "distributor": "Contoso",
        "folder": "security",
        "bronze_folder": True,   # the folder sits under Files, not in SharePoint
        "format": "csv",
        "sheet": None,
        "layout": "list",
        "table": "security",
        "fields": {
            "user": {"aliases": ["User"], "required": True, "type": "text"},
            "culture": {"aliases": ["Culture"], "required": True, "type": "text"},
            "role": {"aliases": ["Role"], "required": False, "type": "text"},
            "privilege": {"aliases": ["Privilege"], "required": True, "type": "text"},
        },
    },
]

# Corrections of mistakes the source does not fix: Contoso decides the value, a builder records it here, and a pull request
# reviews it. One entry per cell: distributor, file name, row number, field, corrected value as the file would write it,
# reason, decided by, decided on. The original value stays in the table cell; a correction that matches no cell becomes an issue.
CORRECTIONS = [
]

# Severity of an issue: an issue blocks when a required field holds no usable value; a blocking issue keeps the row out of
# the gold layer until a corrected file or a correction resolves it. Every other issue is a warning: the row passes and is listed.
REQUIRED_FIELDS = {}
for feed in FEEDS:
    required = {f for f, s in feed["fields"].items() if s["required"]}
    if feed.get("layout") == "stock":
        required.add("count_date")  # a stock row without a count date has no day to count for
    if feed.get("layout") != "list":
        required.add("period")  # a row without the period of its file escapes the check of two deliveries of one period
    for distributor in ([feed["distributor"]] if feed["distributor"] else feed["distributor_words"].values()):
        REQUIRED_FIELDS.setdefault(distributor, set()).update(required)
GRID_DISTRIBUTORS = {feed["distributor"] for feed in FEEDS if feed.get("layout") == "grid"}
# The feeds whose values stay out of the table cell: a security list holds user principal names
NO_CELL_FEEDS = {"security"}


def cells_to_keep(feeds):
    """The mask of the cell rows to keep: every row whose feed is not in NO_CELL_FEEDS."""
    return pa.array([feed not in NO_CELL_FEEDS for feed in feeds], pa.bool_())


NO_USABLE_VALUE = ("missing", "unreadable", "ambiguous separator", "formula not calculated")


def is_blocking(issue, distributor):
    field = next((f for f in sorted(REQUIRED_FIELDS.get(distributor, ()), key=len, reverse=True)
                  if issue.startswith(f.replace("_", " ") + " ") or issue.startswith(f + " ")), None)
    return field is not None and issue.endswith(NO_USABLE_VALUE)

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# MAPPINGS: Contoso's lists, owned by Contoso. A change here goes through a pull request.

# The customs files spell one manufacturer many ways: (spelling found, name it stands for). A pair applies when the whole name
# matches the spelling in capitals with runs of blanks as one blank; a name written like a clean name takes the clean name.
MANUFACTURER_NAME = [  # example rows
    ("\"Example Goods\" Ltd.", "Example Goods Ltd"),
    ("EXAMPLE GOODS LIMITED", "Example Goods Ltd"),
    ("Sample Ind. S.A", "Sample Industries SA"),
]


def name_key(name):
    """The name in capitals with runs of blanks as one blank."""
    return " ".join(name.upper().split()) if isinstance(name, str) else ""


def manufacturer_names():
    """Each name key to its one clean name: the listed spellings first, then each clean name itself. A clean name that is itself a
    listed spelling leads on to the clean name of that spelling, so every spelling of a manufacturer ends at one name."""
    clean = {}
    for spelling, name in MANUFACTURER_NAME:
        clean.setdefault(name_key(spelling), name)
    for _, name in MANUFACTURER_NAME:
        clean.setdefault(name_key(name), name)
    ends = {}
    for key, name in clean.items():
        seen = {key}
        while name_key(name) not in seen:
            seen.add(name_key(name))
            name = clean[name_key(name)]
        ends[key] = name
    return ends


def clean_manufacturers(names):
    """Each manufacturer name as its one clean name; a name that no pair lists stays as the file writes it."""
    clean = manufacturer_names()
    return [clean.get(name_key(n), n) for n in names]


# The wholesale-ERP place of each city spelling, in capitals
CITY_PLACE = {"NORTHPORT": 1, "NORTH PORT": 1, "EASTVALE": 2, "WESTBROOK": 3}  # example rows


def place_ids(cities):
    """The wholesale-ERP place of each city, compared in capitals; None for a city outside the list."""
    return [CITY_PLACE.get(c.strip().upper()) if isinstance(c, str) else None for c in cities]


def retailer_number(value):
    """A tax number is a whole number; a minus before or after the digits makes it negative; trailing dots or a ".0" drop; else None."""
    s = value.strip() if isinstance(value, str) else ""
    s = s[:-2] if s.endswith(".0") else s.rstrip(".")
    negative = s.startswith("-") or s.endswith("-")
    core = s.strip("-")
    if not core.isdecimal() or int(core) >= 2 ** 63:
        return None
    return (-1 if negative else 1) * int(core)


def retailer_numbers(values, correct):
    """Each tax number as a number, with Contoso's correction (wrong number: correct number) applied once."""
    numbers = [retailer_number(v) for v in values]
    return [correct.get(n, n) for n in numbers]


def distributor_names(names, distributors):
    """Each name as the distributor with the same name, in capitals with runs of blanks as one blank; another name stays."""
    clean = {name_key(d): d for d in distributors}
    return [clean.get(name_key(n), n) for n in names]


def as_written(keys, values, carried_over, cells, corrected):
    """The value of each row as the file writes it. A carried-over row holds a value that an earlier run cleaned, so the row takes
    the recorded correction of its cell, else the original value of the table cell."""
    return [(corrected[k] if k in corrected else cells.get(k)) if c else v for k, v, c in zip(keys, values, carried_over)]

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

SELL_OUT_SCHEMA = pa.schema([
    ("run_id", pa.string()), ("folder", pa.string()), ("distributor", pa.string()), ("period", pa.date32()), ("date", pa.date32()),
    ("product_code", pa.string()), ("product_name", pa.string()), ("quantity", pa.float64()), ("city", pa.string()),
    ("client_code", pa.string()), ("client_name", pa.string()), ("tax_no", pa.string()),
    ("document_no", pa.string()), ("file_name", pa.string()), ("sheet", pa.string()), ("row_number", pa.int64()),
    ("excluded_reason", pa.string()), ("issue", pa.string()), ("blocking", pa.bool_()), ("corrections", pa.string()),
    ("carried_over", pa.bool_()),
])
# The table of each list feed: its fields with their types, then the trace columns of sell_out; the owner names its issues
FIELD_TYPES = {"text": pa.string(), "whole number": pa.int64(), "number": pa.float64(), "date": pa.date32()}
LIST_SCHEMAS = {
    feed["table"]: pa.schema(
        [("run_id", pa.string()), ("folder", pa.string())] + [(f, FIELD_TYPES[s["type"]]) for f, s in feed["fields"].items()]
        + [("file_name", pa.string()), ("sheet", pa.string()), ("row_number", pa.int64()), ("excluded_reason", pa.string()),
           ("issue", pa.string()), ("blocking", pa.bool_()), ("corrections", pa.string()), ("carried_over", pa.bool_())]
    )
    for feed in FEEDS if feed.get("layout") == "list"
}
LIST_OWNERS = {feed["table"]: feed["distributor"] for feed in FEEDS if feed.get("layout") == "list"}
# The table of the stock feed: one row per sheet row, with its distributor, period, count date and the trace columns of sell_out
STOCK_SCHEMA = pa.schema([
    ("run_id", pa.string()), ("folder", pa.string()), ("distributor", pa.string()), ("period", pa.date32()), ("count_date", pa.date32()),
    ("count_date_from", pa.string()), ("product_code", pa.string()), ("product_name", pa.string()), ("packs", pa.float64()),
    ("lot", pa.string()), ("expiry_date", pa.date32()), ("file_name", pa.string()), ("sheet", pa.string()), ("row_number", pa.int64()),
    ("excluded_reason", pa.string()), ("issue", pa.string()), ("blocking", pa.bool_()), ("corrections", pa.string()),
    ("carried_over", pa.bool_()),
])
# Every table besides sell_out that a feed writes: the list tables and the stock table
TABLE_SCHEMAS = {**LIST_SCHEMAS, **{feed["table"]: STOCK_SCHEMA for feed in FEEDS if feed.get("layout") == "stock"}}
CELL_SCHEMA = pa.schema([
    ("run_id", pa.string()), ("folder", pa.string()), ("feed", pa.string()), ("distributor", pa.string()), ("file_name", pa.string()),
    ("sheet", pa.string()), ("row_number", pa.int64()), ("column_number", pa.int64()), ("header", pa.string()),
    ("field", pa.string()), ("value", pa.string()), ("carried_over", pa.bool_()),
])
FILE_LOG_SCHEMA = pa.schema([
    ("run_id", pa.string()), ("run_time", pa.timestamp("us", tz="UTC")), ("feed", pa.string()), ("distributor", pa.string()),
    ("folder", pa.string()), ("file_name", pa.string()), ("copy_path", pa.string()), ("file_size", pa.int64()), ("file_modified", pa.timestamp("us", tz="UTC")),
    ("period", pa.date32()), ("is_weekly", pa.bool_()), ("status", pa.string()), ("error_text", pa.string()),
    ("superseded_by", pa.string()), ("sheet", pa.string()), ("sheet_chosen", pa.string()), ("header_row", pa.int64()),
    ("columns_found", pa.string()), ("unmapped_columns", pa.string()), ("missing_optional", pa.string()),
    ("rows_read", pa.int64()), ("rows_kept", pa.int64()), ("quantity_kept", pa.float64()), ("rows_blank", pa.int64()),
    ("rows_total", pa.int64()), ("rows_no_date_no_product", pa.int64()), ("rows_with_issue", pa.int64()), ("rows_blocking", pa.int64()),
    ("rows_warning", pa.int64()), ("issue_counts", pa.string()), ("corrections_applied", pa.int64()),
    ("previous_rows_kept", pa.int64()), ("previous_quantity_kept", pa.float64()), ("change_check", pa.string()),
    ("carried_over_rows", pa.int64()), ("carried_from_run", pa.string()),
    ("http_status", pa.int64()), ("download_attempts", pa.int64()), ("download_seconds", pa.float64()), ("parse_seconds", pa.float64()),
    ("reader_version", pa.string()), ("reused", pa.bool_()), ("name_warning", pa.string()),
])
RUN_LOG_SCHEMA = pa.schema([
    ("run_id", pa.string()), ("run_time", pa.timestamp("us", tz="UTC")), ("files_listed", pa.int64()), ("files_read", pa.int64()),
    ("files_failed", pa.int64()), ("sell_out_rows", pa.int64()), ("cell_rows", pa.int64()), ("bytes_read", pa.int64()),
    ("token_refreshes", pa.int64()), ("import_seconds", pa.float64()), ("setup_seconds", pa.float64()),
    ("list_seconds", pa.float64()), ("plan_seconds", pa.float64()), ("fetch_parse_seconds", pa.float64()),
    ("download_seconds_sum", pa.float64()), ("parse_seconds_sum", pa.float64()), ("compare_seconds", pa.float64()),
    ("write_seconds", pa.float64()), ("code_seconds", pa.float64()), ("outcome", pa.string()),
])
# The exception list with its history: one row per issue of a row, open while the issue appears in the files,
# resolved from the first run in which it no longer appears
ISSUE_SCHEMA = pa.schema([
    ("folder", pa.string()), ("distributor", pa.string()), ("file_name", pa.string()), ("sheet", pa.string()), ("row_number", pa.int64()),
    ("issue", pa.string()), ("severity", pa.string()), ("status", pa.string()), ("date", pa.date32()),
    ("product_code", pa.string()), ("product_name", pa.string()), ("city", pa.string()), ("quantity", pa.float64()),
    ("document_no", pa.string()), ("first_seen", pa.timestamp("us", tz="UTC")), ("last_seen", pa.timestamp("us", tz="UTC")),
    ("resolved_at", pa.timestamp("us", tz="UTC")), ("run_id", pa.string()),
])


class Columns:
    """Rows collected column by column, for a table of the schema."""

    def __init__(self, schema):
        self.schema = schema
        self.data = {name: [] for name in schema.names}

    def add(self, **row):
        for name, values in self.data.items():
            values.append(row.get(name))

    def extend(self, other):
        for name, values in self.data.items():
            values.extend(other.data[name])

    def table(self):
        return pa.table(self.data, schema=self.schema)

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

def normalize(value):
    """A header or sheet name for matching: lower case, a leading apostrophe removed, runs of blanks as one blank."""
    if value is None:
        return ""
    text = str(value).strip().lstrip("'").strip()
    return re.sub(r"\s+", " ", text).lower()


def as_text(value):
    """A cell as text, as the file holds it: a date as ISO text, a whole number without decimals, blank as None."""
    if value is None:
        return None
    if isinstance(value, dt.datetime):
        return value.date().isoformat() if value.time() == dt.time(0) else value.isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    text = str(value).strip()
    return text if text != "" else None


DATE_FORMATS = ("%d.%m.%Y", "%d/%m/%Y", "%d-%m-%Y", "%d,%m,%Y", "%Y-%m-%d", "%d.%m.%y", "%d/%m/%y", "%d-%b %Y")


def parse_date(value):
    """(date, issue). A date cell, an Excel day number, or text day first in one of DATE_FORMATS; anything else is unreadable."""
    if as_text(value) is None:
        return None, "date missing"
    if isinstance(value, dt.datetime):
        return value.date(), None
    if isinstance(value, dt.date):
        return value, None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if 20000 < value < 60000:
            return (dt.datetime(1899, 12, 30) + dt.timedelta(days=float(value))).date(), None
        return None, "date unreadable"
    text = str(value).strip()
    for pattern in DATE_FORMATS:
        try:
            return dt.datetime.strptime(text, pattern).date(), None
        except ValueError:
            continue
    return None, "date unreadable"


def parse_quantity(value, ambiguous_point=True):
    """(number, issue). A number cell, or text with a point as decimal mark or a comma followed by one or two digits.
    A comma followed by three digits ("1,234") is a thousands separator or a decimal mark: the reader does not guess.
    With ambiguous_point, the same holds for a point after one to three digits without a leading zero ("1.234"):
    the sell-out quantities and the stock packs; a list feed reads such a point as a decimal mark."""
    if as_text(value) is None:
        return None, "quantity missing"
    if isinstance(value, bool):
        return None, "quantity unreadable"
    if isinstance(value, (int, float)):
        return float(value), None
    text = str(value).strip()
    if ambiguous_point and re.fullmatch(r"-?[1-9]\d{0,2}\.\d{3}", text):
        return None, "quantity ambiguous separator"
    if re.fullmatch(r"-?\d+(\.\d+)?", text):
        return float(text), None
    if re.fullmatch(r"-?\d+,\d{1,2}", text):
        return float(text.replace(",", ".")), None
    if re.fullmatch(r"-?\d{1,3},\d{3}", text):
        return None, "quantity ambiguous separator"
    return None, "quantity unreadable"


def parse_whole_number(value):
    """(integer, issue). A whole number cell, or text of digits with an optional leading minus; anything else is unreadable."""
    if as_text(value) is None:
        return None, "missing"
    if isinstance(value, bool):
        return None, "unreadable"
    if isinstance(value, int):
        return value, None
    if isinstance(value, float):
        return (int(value), None) if value.is_integer() else (None, "unreadable")
    text = str(value).strip()
    return (int(text), None) if re.fullmatch(r"-?\d+", text) else (None, "unreadable")


def period_of(file_name):
    """The month the file name gives in its first six digits (yyyymm), as the first day of the month."""
    match = re.match(r"^(\d{4})(\d{2})", file_name)
    if not match:
        return None
    try:
        return dt.date(int(match.group(1)), int(match.group(2)), 1)
    except ValueError:
        return None


def date_in(text):
    """The first date written in a text as day.month.year or day/month/year, the words split at blanks and at _-()|;
    a two-digit year is 20yy. None when the text holds no such date."""
    if text is None:
        return None
    for word in re.split(r"[ _\-()|]", str(text)):
        parts = [p for p in re.split(r"[./]", word) if p != ""]
        if len(parts) != 3 or not all(re.fullmatch(r"\d+", p) for p in parts):
            continue
        day, month, year = (int(p) for p in parts)
        try:
            return dt.date(year + 2000 if year < 100 else year, month, day)
        except ValueError:
            continue
    return None


def is_weekly(file_name):
    """A running file carries the word "Week" in its name; the file log keeps the mark as information."""
    return re.search(r"\bweek\b", file_name, re.IGNORECASE) is not None


def modified_of(file_info):
    """The modification time of a listed file, when the listing gives one."""
    value = getattr(file_info, "modifyTime", None)
    if isinstance(value, (int, float)) and value > 0:
        return dt.datetime.fromtimestamp(value / 1000, dt.timezone.utc)
    return None

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# OneLake input and output

def http_get(url, token, timeout):
    """(status, headers, body) of one GET on the OneLake ADLS Gen2 endpoint; a timeout or a network error raises OSError."""
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "x-ms-version": "2023-11-03"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers or {}), b""


def download(path):
    """(bytes or None, HTTP status, attempts, seconds, error) of one path under Files of the bronze Lakehouse. Retries a throttled, failing or timed-out request; refreshes the token once on 401."""
    url = f"{SOURCE_READ_ROOT}/{urllib.parse.quote(path)}"
    started, attempts, refreshed = time.perf_counter(), 0, False
    while True:
        attempts += 1
        token = TOKEN.value
        try:
            status, headers, body = http_get(url, token, DOWNLOAD_TIMEOUT)
            problem = None if status == 200 else f"HTTP {status}"
        except OSError as error:
            status, headers, body, problem = None, {}, b"", f"{type(error).__name__}: {error}"
        if status == 200:
            return body, status, attempts, time.perf_counter() - started, None
        if status == 401 and not refreshed:
            TOKEN.refresh(token)
            refreshed = True
            continue
        retryable = status is None or status == 429 or status >= 500
        if not retryable or attempts >= DOWNLOAD_ATTEMPTS:
            return None, status, attempts, time.perf_counter() - started, f"{problem} after {attempts} attempt(s)"
        retry_after = headers.get("Retry-After") or headers.get("retry-after")
        wait = min(float(retry_after), RETRY_AFTER_CAP) if retry_after and str(retry_after).isdigit() else BACKOFF_SECONDS[min(attempts, len(BACKOFF_SECONDS)) - 1]
        time.sleep(wait)


def copied_files():
    """The files that SharePoint holds, from the table file_version of bronze: for each folder the entries with name, size,
    modifyTime (milliseconds) and path, the copy to read. A folder whose files are all missing in SharePoint has no entry."""
    versions = DeltaTable(FILE_VERSION, storage_options=storage_options()).to_pyarrow_table().to_pylist()
    known = {v["folder"].split("/")[0] for v in versions}
    unknown = sorted({f["folder"] for f in FEEDS if not f.get("bronze_folder")} - known)
    if unknown:  # an empty table here empties gold, so the run stops before the first write
        raise RuntimeError(f"Bronze holds no copy of any file of: {', '.join(unknown)}")
    folders = {}
    for v in sorted(versions, key=lambda v: (v["folder"], v["file_name"])):
        if v["is_current"] and v["missing_since"] is None:
            folders.setdefault(v["folder"], []).append(SimpleNamespace(
                name=v["file_name"], size=v["file_size"], path=v["copy_path"],
                modifyTime=int(v["file_modified"].timestamp() * 1000) if v["file_modified"] else None))
    return folders


def read_previous(table_name, columns=None, file_names=None):
    """The table as silver holds it now, only the given columns and the rows of the given files, filtered in Arrow;
    None when the table does not exist yet."""
    try:
        table = DeltaTable(f"{TARGET_ROOT}/{table_name}", storage_options=storage_options()).to_pyarrow_table()
    except TableNotFoundError:
        return None
    if file_names:
        table = table.filter(pc.is_in(table["file_name"], value_set=pa.array(sorted(file_names))))
    if columns:
        table = table.select([c for c in columns if c in table.column_names])
    return table


def aligned(table, schema, carried_over=True):
    """A previous table in the columns of the current schema, with the mark carried_over."""
    columns = {}
    for field in schema:
        if field.name == "carried_over":
            columns[field.name] = pa.array([carried_over] * table.num_rows, pa.bool_())
        elif field.name in table.column_names:
            columns[field.name] = table[field.name].cast(field.type)
        else:
            columns[field.name] = pa.nulls(table.num_rows, field.type)
    return pa.table(columns, schema=schema)

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Workbook reading

# The recorded corrections by distributor, file and row; the corrections applied in this run
CORRECTION_INDEX = {}
for correction in CORRECTIONS:
    key = (correction["distributor"], correction["file_name"], int(correction["row_number"]))
    CORRECTION_INDEX.setdefault(key, {})[correction["field"]] = correction
APPLIED_CORRECTIONS = set()

def find_header(top_rows, feed):
    """(row index, field -> column, error) for the first of the top rows that names every required field; (None, None, None) when none does.
    A grid feed takes the first of the top rows with at least min_header_texts texts after the first column."""
    if feed.get("layout") == "grid":
        for index, values in enumerate(top_rows):
            if sum(1 for v in values[1:] if isinstance(v, str) and as_text(v) is not None) >= feed["grid"]["min_header_texts"]:
                return index, {feed["grid"]["row_field"]: 0}, None
        return None, None, None
    for index, values in enumerate(top_rows):
        names = [normalize(v) for v in values]
        matches = {}
        for field, spec in feed["fields"].items():
            aliases = {normalize(a) for a in spec["aliases"]}
            matches[field] = [i for i, n in enumerate(names) if n and n in aliases]
        if not all(matches[f] for f, s in feed["fields"].items() if s["required"]):
            continue
        doubled = [f"{f} ({len(c)} columns)" for f, c in matches.items() if len(c) > 1]
        if doubled:
            return index, None, f"Header row {index + 1}: a field matches several columns: {', '.join(doubled)}"
        return index, {f: c[0] for f, c in matches.items() if c}, None
    return None, None, None


def choose_sheet(workbook, feed):
    """(sheet, how chosen, header row index, field -> column, error). The named sheet first; only when it is missing,
    the one other sheet whose header holds every required field. Anything else fails the file."""
    top = lambda name: list(workbook[name].iter_rows(max_row=HEADER_SEARCH_ROWS, values_only=True))
    named = [n for n in workbook.sheetnames if feed["sheet"] and normalize(n) == normalize(feed["sheet"])]
    if named:
        index, columns, error = find_header(top(named[0]), feed)
        if index is None:
            error = f"Sheet '{named[0]}' holds no header with the required fields in its first {HEADER_SEARCH_ROWS} rows."
        return named[0], "by name", index, columns, error
    candidates = [(n,) + find_header(top(n), feed) for n in workbook.sheetnames]
    candidates = [c for c in candidates if c[1] is not None]
    if len(candidates) == 1:
        name, index, columns, error = candidates[0]
        return name, "by headers", index, columns, error
    no_name = f"No sheet named '{feed['sheet']}' and" if feed["sheet"] else "No sheet name set and"
    if not candidates:
        return None, None, None, None, f"{no_name} no sheet with the required fields; sheets: {', '.join(workbook.sheetnames)}"
    return None, None, None, None, f"{no_name} several sheets with the required fields: {', '.join(c[0] for c in candidates)}"


def parse_grid(feed, log, content, sheet, header_index, sheet_rows, cells, rows):
    """Parses a grid sheet: one sell_out row for each filled cell, with the product of the row and the city of the column.
    A total column is never read; a total row, a row without a product and a product row without any quantity are kept as one
    excluded row each; an empty cell is no sale and gives no row."""
    name, period, grid = log["file_name"], log["period"], feed["grid"]
    totals = {normalize(t) for t in grid["total_labels"]}
    headers = [as_text(h) for h in sheet_rows[header_index]]
    value_columns = [(i, h) for i, h in enumerate(headers) if i > 0 and h and normalize(h) not in totals]
    log["header_row"] = header_index + 1
    log["columns_found"] = " | ".join(h for h in headers if h)
    log["unmapped_columns"] = " | ".join(h for i, h in enumerate(headers) if i > 0 and h and normalize(h) in totals) or None

    # Cells of the grid that hold a formula: the reader takes the stored value and marks the row
    formula_cells = set()
    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=False)
    try:
        for offset, r in enumerate(workbook[sheet].iter_rows(min_row=header_index + 2, values_only=True)):
            for i, _ in value_columns:
                if i < len(r) and isinstance(r[i], str) and r[i].startswith("="):
                    formula_cells.add((offset, i))
    finally:
        workbook.close()

    corrections_here = {k[2]: v for k, v in CORRECTION_INDEX.items() if k[0] == feed["distributor"] and k[1] == name}
    row_of_number = {}
    full_rows = {}
    for offset, values in enumerate(sheet_rows[header_index + 1:]):
        row_number = header_index + 2 + offset
        values = list(values) + [None] * (len(headers) - len(values))
        full_rows[row_number] = tuple(as_text(v) for v in values)
        label = as_text(values[0])
        if label is not None:
            cells.add(run_id=RUN_ID, feed=feed["feed"], distributor=feed["distributor"], file_name=name, sheet=sheet,
                      row_number=row_number, column_number=1, header=headers[0], field=grid["row_field"], value=label, carried_over=False)
        filled = []
        for i, city in value_columns:
            text = as_text(values[i])
            if text is not None:
                cells.add(run_id=RUN_ID, feed=feed["feed"], distributor=feed["distributor"], file_name=name, sheet=sheet,
                          row_number=row_number, column_number=i + 1, header=city, field=grid["value_field"], value=text, carried_over=False)
                filled.append((i, city))

        base = dict(run_id=RUN_ID, distributor=feed["distributor"], period=period, date=None, product_code=None,
                    product_name=label, document_no=None, file_name=name, sheet=sheet, row_number=row_number,
                    blocking=False, corrections=None, carried_over=False)
        if label is None and not filled:
            rows.add(**base, city=None, quantity=None, excluded_reason="blank row", issue=None)
            log["rows_blank"] += 1
            continue
        log["rows_read"] += 1
        if label is not None and normalize(label) in totals:
            rows.add(**base, city=None, quantity=None, excluded_reason="total row", issue=None)
            log["rows_total"] += 1
            continue
        if label is None:
            rows.add(**base, city=None, quantity=None, excluded_reason="no product name", issue=None)
            log["rows_no_date_no_product"] += 1
            continue
        if not filled:
            rows.add(**base, city=None, quantity=None, excluded_reason="no quantity", issue=None)
            continue
        for i, city in filled:
            raw, applied = values[i], []
            correction = corrections_here.get(row_number, {}).get(f"{grid['value_field']}:{city}")
            if correction is not None:
                raw = correction["value"]
                applied.append(f"{grid['value_field']} {city}: {correction['reason']}")
                APPLIED_CORRECTIONS.add((feed["distributor"], name, row_number, f"{grid['value_field']}:{city}"))
                log["corrections_applied"] += 1
            quantity, quantity_issue = parse_quantity(raw)
            issues = [quantity_issue] if quantity_issue else []
            if period is None:
                issues.append("period missing")
            if (row_number - header_index - 2, i) in formula_cells and not applied:
                issues.append("quantity from formula" if values[i] is not None else "quantity formula not calculated")
            row_of_number.setdefault(row_number, []).append(len(rows.data["run_id"]))
            rows.add(**{**base, "blocking": any(is_blocking(x, feed["distributor"]) for x in issues),
                        "corrections": "; ".join(applied) or None},
                     city=city, quantity=quantity, excluded_reason=None, issue="; ".join(issues) or None)
            log["rows_kept"] += 1
            log["quantity_kept"] += quantity or 0.0

    # Duplicate lines: product rows equal in every column are flagged on each of their cells, never removed
    same = {}
    for row_number in row_of_number:
        same.setdefault(full_rows[row_number], []).append(row_number)
    data = rows.data
    for numbers in same.values():
        if len(numbers) > 1:
            for row_number in numbers:
                for i in row_of_number[row_number]:
                    data["issue"][i] = "; ".join(filter(None, [data["issue"][i], "duplicate line"]))

    issue_counts = Counter()
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None and data["issue"][i]:
            log["rows_with_issue"] += 1
            log["rows_blocking" if data["blocking"][i] else "rows_warning"] += 1
            issue_counts.update(data["issue"][i].split("; "))
    log["issue_counts"] = "; ".join(f"{k}: {v}" for k, v in sorted(issue_counts.items())) or None
    return cells, rows


def parse_list(feed, log, sheet, header_index, columns, sheet_rows, cells):
    """Parses a list sheet into the rows of the feed's table: each field typed as the feed defines; a required field
    without a usable value is a blocking issue, an optional one is empty; rows equal in every column are flagged, never removed."""
    name, table = log["file_name"], feed["table"]
    rows = Columns(LIST_SCHEMAS[table])
    headers = [as_text(h) for h in sheet_rows[header_index]]
    log["header_row"] = header_index + 1
    log["columns_found"] = " | ".join(h for h in headers if h)
    log["unmapped_columns"] = " | ".join(h for i, h in enumerate(headers) if h and i not in columns.values()) or None
    log["missing_optional"] = " | ".join(f for f, s in feed["fields"].items() if not s["required"] and f not in columns) or None
    full_rows = []
    for offset, values in enumerate(sheet_rows[header_index + 1:]):
        full_rows.append(tuple(as_text(v) for v in values))
        row_number = header_index + 2 + offset
        raw = {f: (values[i] if i < len(values) else None) for f, i in columns.items()}
        for field, i in columns.items():
            text = as_text(raw[field])
            if text is not None:
                cells.add(run_id=RUN_ID, feed=feed["feed"], distributor=feed["distributor"], file_name=name, sheet=sheet,
                          row_number=row_number, column_number=i + 1, header=headers[i], field=field, value=text, carried_over=False)
        typed, issues = {}, []
        for field, spec in feed["fields"].items():
            if spec["type"] == "whole number":
                typed[field], problem = parse_whole_number(raw.get(field))
            elif spec["type"] == "number":
                typed[field], problem = parse_quantity(raw.get(field), ambiguous_point=False)
                problem = problem.replace("quantity ", "", 1) if problem else None
            elif spec["type"] == "date":
                typed[field], problem = parse_date(raw.get(field))
                problem = problem.replace("date ", "", 1) if problem else None
            else:
                typed[field], problem = as_text(raw.get(field)), None if as_text(raw.get(field)) is not None else "missing"
            if problem and (spec["required"] or problem != "missing"):
                issues.append(f"{field.replace('_', ' ')} {problem}")
        if not any(as_text(v) is not None for v in values):
            reason, issues = "blank row", []
            log["rows_blank"] += 1
        else:
            reason = None
            log["rows_read"] += 1
            log["rows_kept"] += 1
        rows.add(run_id=RUN_ID, **typed, file_name=name, sheet=sheet, row_number=row_number, excluded_reason=reason,
                 issue="; ".join(issues) or None, blocking=any(is_blocking(i, feed["distributor"]) for i in issues),
                 corrections=None, carried_over=False)
    data = rows.data
    same = {}
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None:
            same.setdefault(full_rows[i], []).append(i)
    for indexes in same.values():
        if len(indexes) > 1:
            for i in indexes:
                data["issue"][i] = "; ".join(filter(None, [data["issue"][i], "duplicate line"]))
    issue_counts = Counter()
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None and data["issue"][i]:
            log["rows_with_issue"] += 1
            log["rows_blocking" if data["blocking"][i] else "rows_warning"] += 1
            issue_counts.update(data["issue"][i].split("; "))
    log["issue_counts"] = "; ".join(f"{k}: {v}" for k, v in sorted(issue_counts.items())) or None
    return cells, rows


def parse_stock(feed, log, content, sheet, header_index, columns, sheet_rows, cells):
    """Parses a stock sheet into the rows of the stock table: one row per sheet row. A blank, total, supplier or productless
    row is kept with its reason; a product row carries its issues; rows equal in every column are flagged, never removed."""
    name, period, distributor = log["file_name"], log["period"], feed["distributor"]
    rows = Columns(STOCK_SCHEMA)
    headers = [as_text(h) for h in sheet_rows[header_index]]
    log["header_row"] = header_index + 1
    log["columns_found"] = " | ".join(h for h in headers if h)
    log["unmapped_columns"] = " | ".join(h for i, h in enumerate(headers) if h and i not in columns.values()) or None
    log["missing_optional"] = " | ".join(f for f, s in feed["fields"].items() if not s["required"] and f not in columns) or None

    # The count date of the file: the sheet name, else the title rows above the header, else the file name, else the subfolder name
    title = " ".join(t for r in sheet_rows[:header_index] for t in (as_text(v) for v in r) if t)
    count_date, count_date_from = None, None
    for source, text in (("sheet name", sheet), ("title rows", title), ("file name", name.rsplit(".", 1)[0]),
                         ("subfolder name", feed["subfolder"])):
        count_date = date_in(text)
        if count_date is not None:
            count_date_from = source
            break

    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=False)
    try:
        formula_fields = [
            {f for f, i in columns.items() if i < len(r) and isinstance(r[i], str) and r[i].startswith("=")}
            for r in workbook[sheet].iter_rows(min_row=header_index + 2, values_only=True)
        ]
    finally:
        workbook.close()

    corrections_here = {k[2]: v for k, v in CORRECTION_INDEX.items() if k[0] == distributor and k[1] == name}
    totals = {normalize(t) for t in feed.get("total_labels", [])}
    suppliers = {normalize(t) for t in feed.get("supplier_labels", [])}
    full_rows = []
    for offset, values in enumerate(sheet_rows[header_index + 1:]):
        full_rows.append(tuple(as_text(v) for v in values))
        row_number = header_index + 2 + offset
        raw = {f: (values[i] if i < len(values) else None) for f, i in columns.items()}
        for field, i in columns.items():
            text = as_text(raw[field])
            if text is not None:
                cells.add(run_id=RUN_ID, feed=feed["feed"], distributor=distributor, file_name=name, sheet=sheet,
                          row_number=row_number, column_number=i + 1, header=headers[i], field=field, value=text, carried_over=False)

        applied = []
        for field, correction in corrections_here.get(row_number, {}).items():
            if field in columns:
                raw[field] = correction["value"]
                applied.append(f"{field}: {correction['reason']}")
                APPLIED_CORRECTIONS.add((distributor, name, row_number, field))
        log["corrections_applied"] += len(applied)
        corrected_fields = {a.split(":")[0] for a in applied}

        product_code, product_name = as_text(raw.get("product_code")), as_text(raw.get("product_name"))
        packs, packs_issue = parse_quantity(raw.get("packs"))
        expiry_date, expiry_issue = parse_date(raw.get("expiry_date"))

        issues = []
        # a label counts only in the product code or product name column: a summary table beside the data can share the row
        labels = {normalize(raw.get(f)) for f in ("product_code", "product_name") if raw.get(f) is not None}
        if not any(as_text(v) is not None for v in values):
            reason = "blank row"
            log["rows_blank"] += 1
        elif labels & totals:
            reason = "total row"
            log["rows_total"] += 1
        elif labels & suppliers:
            reason = "supplier row"
        elif product_code is None and product_name is None:
            reason = "no product"
            log["rows_no_date_no_product"] += 1
        else:
            reason = None
            if period is None:
                issues.append("period missing")
            if count_date is None:
                issues.append("count date missing")
            if product_name is None:
                issues.append("product name missing")
            if packs_issue:
                issues.append(packs_issue.replace("quantity", "packs", 1))
            if "product_code" in columns and product_code is None:
                issues.append("product code missing")
            if expiry_issue and expiry_issue != "date missing":
                issues.append(expiry_issue.replace("date", "expiry date", 1))
            for field in sorted((formula_fields[offset] if offset < len(formula_fields) else set()) - corrected_fields):
                issues.append(f"{field.replace('_', ' ')} from formula" if raw.get(field) is not None
                              else f"{field.replace('_', ' ')} formula not calculated")
            log["rows_kept"] += 1
            log["quantity_kept"] += packs or 0.0
        if reason != "blank row":
            log["rows_read"] += 1

        rows.add(run_id=RUN_ID, distributor=distributor, period=period, count_date=count_date, count_date_from=count_date_from,
                 product_code=product_code, product_name=product_name, packs=packs, lot=as_text(raw.get("lot")),
                 expiry_date=expiry_date, file_name=name, sheet=sheet, row_number=row_number, excluded_reason=reason,
                 issue="; ".join(issues) or None, blocking=any(is_blocking(i, distributor) for i in issues),
                 corrections="; ".join(applied) or None, carried_over=False)

    data = rows.data
    same = {}
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None:
            same.setdefault(full_rows[i], []).append(i)
    for indexes in same.values():
        if len(indexes) > 1:
            for i in indexes:
                data["issue"][i] = "; ".join(filter(None, [data["issue"][i], "duplicate line"]))
    issue_counts = Counter()
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None and data["issue"][i]:
            log["rows_with_issue"] += 1
            log["rows_blocking" if data["blocking"][i] else "rows_warning"] += 1
            issue_counts.update(data["issue"][i].split("; "))
    log["issue_counts"] = "; ".join(f"{k}: {v}" for k, v in sorted(issue_counts.items())) or None
    return cells, rows


def month_of(day):
    return day.replace(day=1)


def main_month(days, named):
    """The month with the most days of a file; the month of the file name breaks a tie and stands when the file holds no day."""
    counts = Counter(month_of(d) for d in days)
    return max(counts, key=lambda m: (counts[m], m == named, m)) if counts else named


def parse_workbook(feed, log, content):
    """Parses the bytes of one workbook into its own cells and rows (sell_out, or the feed's table for a list feed);
    the log row receives the checks."""
    name, period = log["file_name"], log["period"]
    cells, rows = Columns(CELL_SCHEMA), Columns(SELL_OUT_SCHEMA)

    if feed.get("format") == "csv":
        sheet_rows = [tuple(row) for row in csv.reader(io.StringIO(content.decode("utf-8-sig")))]
        header_index, columns, error = find_header(sheet_rows[:HEADER_SEARCH_ROWS], feed)
        if header_index is None:
            error = f"The file holds no header with the required fields in its first {HEADER_SEARCH_ROWS} rows."
        if error:
            raise ValueError(error)
        return parse_list(feed, log, None, header_index, columns, sheet_rows, cells)

    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    try:
        sheet, chosen, header_index, columns, error = choose_sheet(workbook, feed)
        log["sheet"], log["sheet_chosen"] = sheet, chosen
        if error:
            raise ValueError(error)
        sheet_rows = list(workbook[sheet].iter_rows(values_only=True))
    finally:
        workbook.close()

    if feed.get("layout") == "grid":
        return parse_grid(feed, log, content, sheet, header_index, sheet_rows, cells, rows)
    if feed.get("layout") == "list":
        return parse_list(feed, log, sheet, header_index, columns, sheet_rows, cells)
    if feed.get("layout") == "stock":
        return parse_stock(feed, log, content, sheet, header_index, columns, sheet_rows, cells)

    # The cells of a mapped column that hold a formula: the reader takes the stored value and marks the row,
    # so no Excel calculation passes unseen
    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=False)
    try:
        formula_fields = [
            {f for f, i in columns.items() if i < len(r) and isinstance(r[i], str) and r[i].startswith("=")}
            for r in workbook[sheet].iter_rows(min_row=header_index + 2, values_only=True)
        ]
    finally:
        workbook.close()

    headers = [as_text(h) for h in sheet_rows[header_index]]
    log["header_row"] = header_index + 1
    log["columns_found"] = " | ".join(h for h in headers if h)
    log["unmapped_columns"] = " | ".join(h for i, h in enumerate(headers) if h and i not in columns.values()) or None
    log["missing_optional"] = " | ".join(f for f, s in feed["fields"].items() if not s["required"] and f not in columns) or None

    corrections_here = {k[2]: v for k, v in CORRECTION_INDEX.items() if k[0] == feed["distributor"] and k[1] == name}
    totals = {normalize(t) for t in feed.get("total_labels", [])}
    # The days in the file give the month; the month of the file name is only a hint
    date_column = columns["date"]
    days = [parse_date(r[date_column])[0] for r in sheet_rows[header_index + 1:] if date_column < len(r)]
    period = log["period"] = main_month([d for d in days if d], log["period"])
    if period != period_of(name):
        log["name_warning"] = f"The days in the file belong to {period:%Y-%m}; the file name says another month or none."
    full_rows = []  # every column of each sheet row, mapped or not, for the duplicate check
    for offset, values in enumerate(sheet_rows[header_index + 1:]):
        full_rows.append(tuple(as_text(v) for v in values))
        row_number = header_index + 2 + offset
        raw = {f: (values[i] if i < len(values) else None) for f, i in columns.items()}
        for field, i in columns.items():
            text = as_text(raw[field])
            if text is not None:
                cells.add(run_id=RUN_ID, feed=feed["feed"], distributor=feed["distributor"], file_name=name, sheet=sheet,
                          row_number=row_number, column_number=i + 1, header=headers[i], field=field, value=text, carried_over=False)

        # A recorded correction replaces the value before parsing; the cell table keeps the original value
        applied = []
        for field, correction in corrections_here.get(row_number, {}).items():
            if field in columns:
                raw[field] = correction["value"]
                applied.append(f"{field}: {correction['reason']}")
                APPLIED_CORRECTIONS.add((feed["distributor"], name, row_number, field))
        log["corrections_applied"] += len(applied)
        corrected_fields = {a.split(":")[0] for a in applied}

        date, date_issue = parse_date(raw.get("date"))
        product_name = as_text(raw.get("product_name"))
        quantity, quantity_issue = parse_quantity(raw.get("quantity"))

        issues = []
        if not any(as_text(v) is not None for v in values):
            reason = "blank row"
            log["rows_blank"] += 1
        elif any(normalize(v) in totals for v in values if v is not None):
            reason = "total row"
            log["rows_total"] += 1
        elif as_text(raw.get("date")) is None and product_name is None:
            reason = "no date and no product name"
            log["rows_no_date_no_product"] += 1
        else:
            reason = None
            if period is None:
                issues.append("period missing")
            if date_issue:
                issues.append(date_issue)
            elif period is not None and (date.year, date.month) != (period.year, period.month):
                issues.append("date outside period")
            if product_name is None:
                issues.append("product name missing")
            if quantity_issue:
                issues.append(quantity_issue)
            if "product_code" in columns and as_text(raw.get("product_code")) is None:
                issues.append("product code missing")
            if as_text(raw.get("tax_no")) is not None and retailer_number(as_text(raw.get("tax_no"))) is None:
                issues.append("tax_no unreadable")
            for field in sorted((formula_fields[offset] if offset < len(formula_fields) else set()) - corrected_fields):
                issues.append(f"{field} from formula" if raw.get(field) is not None else f"{field} formula not calculated")
            log["rows_kept"] += 1
            log["quantity_kept"] += quantity or 0.0
        if reason != "blank row":
            log["rows_read"] += 1

        rows.add(run_id=RUN_ID, distributor=feed["distributor"], period=period, date=date,
                 product_code=as_text(raw.get("product_code")), product_name=product_name, quantity=quantity,
                 city=as_text(raw.get("city")), client_code=as_text(raw.get("client_code")),
                 client_name=as_text(raw.get("client_name")), tax_no=as_text(raw.get("tax_no")),
                 document_no=as_text(raw.get("document_no")), file_name=name, sheet=sheet,
                 row_number=row_number, excluded_reason=reason, issue="; ".join(issues) or None,
                 blocking=any(is_blocking(i, feed["distributor"]) for i in issues), corrections="; ".join(applied) or None, carried_over=False)

    # Duplicate lines: rows of one file with the same value in every column of the sheet, mapped or not, are flagged,
    # never removed; rows equal in the mapped fields only can be two buyers and are no duplicate
    data = rows.data
    same = {}
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None:
            same.setdefault(full_rows[i], []).append(i)
    for indexes in same.values():
        if len(indexes) > 1:
            for i in indexes:
                data["issue"][i] = "; ".join(filter(None, [data["issue"][i], "duplicate line"]))

    issue_counts = Counter()
    for i, reason in enumerate(data["excluded_reason"]):
        if reason is None and data["issue"][i]:
            log["rows_with_issue"] += 1
            log["rows_blocking" if data["blocking"][i] else "rows_warning"] += 1
            issue_counts.update(data["issue"][i].split("; "))
    log["issue_counts"] = "; ".join(f"{k}: {v}" for k, v in sorted(issue_counts.items())) or None
    return cells, rows

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Phase 0 (background): the previous file log, needed only for the change check, is read while the run goes on
background = ThreadPoolExecutor(max_workers=2)
previous_log_future = background.submit(read_previous, "file_log")
previous_issue_future = background.submit(read_previous, "issue")

# Phase 1, inventory: the files of every feed folder, metadata only: the copies from file_version, the feed `security` from its folder. A feed with subfolders lists the files of each
# subfolder, and each file gets the feed with its own folder, period and distributor (None when the file name names none).
def file_feed(feed, subfolder, file_name):
    """The feed of one file of a feed with subfolders: the folder of the file, the period from the date in the subfolder name
    as the first day of its month, and the distributor and the reason not to read from the words of the file name."""
    words = re.findall(r"[A-Z]+", file_name.upper())
    distributor, not_read, warning = None, None, None
    for word, (owner, reason) in feed.get("not_read_words", {}).items():
        if word in words:
            distributor, not_read = owner, reason
    if not_read is None:
        found = {d for w, d in feed["distributor_words"].items() if w in words}
        if not found:  # no known word: a word one or two letters off a known word counts, when it is close to one distributor only
            found = {feed["distributor_words"][c] for w in words if len(w) >= 4
                     for c in difflib.get_close_matches(w, feed["distributor_words"], n=5, cutoff=0.8)}
            warning = "The file name holds no known distributor; the closest name was taken."
        distributor = found.pop() if len(found) == 1 else None
    day = date_in(subfolder)
    return {**feed, "folder": f"{feed['folder']}/{subfolder}", "subfolder": subfolder, "distributor": distributor,
            "not_read": not_read, "name_warning": warning if distributor else None, "period": day.replace(day=1) if day else None}


listed = []
with timed("list"):
    folders = copied_files()
    for feed in FEEDS:
        if feed.get("bronze_folder"):
            for info in notebookutils.fs.ls(f"{SOURCE_LIST_ROOT}/{feed['folder']}"):
                if not info.isDir and not info.name.startswith("~$"):
                    listed.append((feed, SimpleNamespace(name=info.name, size=info.size, path=f"{feed['folder']}/{info.name}",
                                                         modifyTime=getattr(info, "modifyTime", None))))
            continue
        for folder, files in folders.items():
            top, _, subfolder = folder.partition("/")
            if top == feed["folder"] and (feed.get("subfolders") or not subfolder):
                listed += [(file_feed(feed, subfolder, f.name) if feed.get("subfolders") else feed, f) for f in files]


# The version of the reader and of the lists that a read applies: another version reads every file again
READER_VERSION = hashlib.sha256(repr((READER, FEEDS, CORRECTIONS, MANUFACTURER_NAME, CITY_PLACE)).encode()).hexdigest()[:16]


def new_log(feed, file_info):
    name = file_info.name
    return {
        "run_id": RUN_ID, "run_time": RUN_TIME, "feed": feed["feed"], "distributor": feed["distributor"],
        "folder": feed["folder"], "file_name": name, "copy_path": file_info.path, "file_size": int(file_info.size or 0),
        "file_modified": modified_of(file_info), "period": feed["period"] if feed.get("subfolders") else period_of(name),
        "is_weekly": is_weekly(name),
        "status": "to read", "error_text": None, "superseded_by": None, "sheet": None, "sheet_chosen": None,
        "header_row": None, "columns_found": None, "unmapped_columns": None, "missing_optional": None,
        "rows_read": 0, "rows_kept": 0, "quantity_kept": 0.0, "rows_blank": 0, "rows_total": 0, "rows_no_date_no_product": 0,
        "rows_with_issue": 0, "rows_blocking": 0, "rows_warning": 0, "issue_counts": None, "corrections_applied": 0,
        "previous_rows_kept": None, "previous_quantity_kept": None,
        "change_check": None, "carried_over_rows": 0, "carried_from_run": None,
        "http_status": None, "download_attempts": 0, "download_seconds": None, "parse_seconds": None,
        "reader_version": READER_VERSION, "reused": False, "name_warning": feed.get("name_warning"),
    }


# Phase 2, plan: from the listing alone, which files to read. Not a workbook: skipped.
# A sell-out with days: every file is read, and phase 4 counts each day from one file, so no choice rests on a file name.
# Another feed with several files for one month: the files wait in the order monthly, running, each the latest modification first;
# the first file is read, and the next file only when the file before fails.
# A file that the last run read, with the same bytes and the same reader, is not read again: its rows come from silver.
def by_day(feed):
    """Whether the feed dates each row of the sell-out by day."""
    return feed["feed"] == "sell_out" and feed.get("layout") != "grid"


def file_key(row):
    return row["folder"], row["file_name"]


def is_unchanged(log, earlier, feed):
    """Whether the last run read the same bytes with the same reader. The path of a copy holds the hash of the bytes; a file outside the
    copies compares the size and the modification time. A file with a recorded correction is always read."""
    if (earlier is None or read_every_file or earlier["status"] != "read" or earlier.get("reader_version") != log["reader_version"]
            or earlier["copy_path"] != log["copy_path"] or any(c["file_name"] == log["file_name"] for c in CORRECTIONS)):
        return False
    return not feed.get("bronze_folder") or (log["file_modified"] is not None and earlier["file_modified"] == log["file_modified"]
                                             and earlier["file_size"] == log["file_size"])


with timed("plan"):
    plan = [(feed, new_log(feed, info)) for feed, info in listed]
    months, waiting = {}, {}
    feed_of = {id(log): feed for feed, log in plan}
    for feed, log in plan:
        extension = "." + feed.get("format", "xlsx")
        if not log["file_name"].lower().endswith(extension):
            log["status"], log["error_text"] = "skipped", "Not an .xlsx workbook." if extension == ".xlsx" else f"Not a {extension} file."
        elif feed.get("not_read"):
            log["status"], log["error_text"] = "not read", feed["not_read"]
        elif feed.get("subfolders") and feed["distributor"] is None:
            log["status"], log["error_text"] = "failed", "The file name holds no word of exactly one distributor."
        elif feed.get("layout") == "grid" and log["period"] is None:
            log["status"], log["error_text"] = "failed", "The file name gives no month, and the file holds no days."
        elif log["period"] is not None and not by_day(feed):
            months.setdefault((log["feed"], log["distributor"], log["period"]), []).append(log)
    for logs in months.values():
        if len(logs) < 2:
            continue
        if any(l["file_modified"] is None for l in logs):
            for l in logs:
                l["status"], l["error_text"] = "failed", "Several files for one month, and a modification time is missing."
            continue
        first, *others = sorted(sorted(logs, key=lambda l: l["file_modified"], reverse=True), key=lambda l: l["is_weekly"])
        for l in others:
            l["status"], l["superseded_by"] = "superseded", first["file_name"]
        waiting[id(first)] = others
    file_logs = [log for _, log in plan]
    previous_log = previous_log_future.result()
    before = {file_key(row): row for row in previous_log.to_pylist()} if previous_log is not None else {}
    REUSED = ("sheet", "sheet_chosen", "header_row", "columns_found", "unmapped_columns", "missing_optional", "rows_read", "rows_kept",
              "quantity_kept", "rows_blank", "rows_total", "rows_no_date_no_product", "rows_with_issue", "rows_blocking", "rows_warning",
              "issue_counts", "corrections_applied", "period", "name_warning")

    def take(files):
        """The files of the list that need a read; an unchanged file takes its log of the last run instead."""
        fresh = []
        for feed, log in files:
            earlier = before.get(file_key(log))
            if is_unchanged(log, earlier, feed):
                log.update({name: earlier[name] for name in REUSED}, status="read", reused=True)
            else:
                fresh.append((feed, log))
        return fresh

    to_read = take([(feed, log) for feed, log in plan if log["status"] == "to read"])
    # Nothing new since the last run: the same files with the same outcome and no failed file
    same_files = {file_key(l): (l["status"], l["copy_path"], l["file_modified"]) for l in file_logs} == {
        k: (r["status"], r["copy_path"], r["file_modified"]) for k, r in before.items()}
    nothing_new = not to_read and same_files and not any(l["status"] == "failed" for l in file_logs)

if nothing_new:
    write_deltalake(f"{TARGET_ROOT}/run_log", pa.Table.from_pylist([{
        "run_id": RUN_ID, "run_time": RUN_TIME, "files_listed": len(file_logs), "files_read": 0, "files_failed": 0, "bytes_read": 0,
        "code_seconds": round(time.perf_counter() - CODE_START, 3), "outcome": "nothing new"}], schema=RUN_LOG_SCHEMA),
        mode="append", storage_options=storage_options())
    notebookutils.notebook.exit("No new or changed file: silver stays as it is.")

# The tables as silver holds them: the source of the rows of unchanged files and of failed files, and of the month check
known_folder = {}
for l in file_logs:
    for key in ((l["distributor"], l["file_name"]), (l["distributor"], l["file_name"], l["period"])):
        known_folder.setdefault(key, set()).add(l["folder"])


def with_folder(name, table):
    """A previous table with the column folder; a table from before the column takes the folder that holds the file name of the distributor,
    with the month of the row when two folders of the distributor hold the name."""
    if table is None or "folder" in table.column_names:
        return table
    owners = [LIST_OWNERS[name]] * table.num_rows if name in LIST_OWNERS else table["distributor"].to_pylist()
    periods = table["period"].to_pylist() if "period" in table.column_names else [None] * table.num_rows
    folders = []
    for owner, file_name, period in zip(owners, table["file_name"].to_pylist(), periods):
        found = known_folder.get((owner, file_name), ())
        if len(found) > 1:
            found = known_folder.get((owner, file_name, period), ())
        folders.append(next(iter(found)) if len(found) == 1 else None)
    return table.append_column("folder", pa.array(folders, pa.string()))


with timed("plan"):
    names = ["sell_out", "cell", *TABLE_SCHEMAS]
    with ThreadPoolExecutor(max_workers=4) as pool:
        held = dict(zip(names, pool.map(lambda name: with_folder(name, read_previous(name)), names)))
    held_files = {k for name, t in held.items() if t is not None and name != "cell"
                  for k in set(zip(t["folder"].to_pylist(), t["file_name"].to_pylist()))}

# Phase 3, fetch and parse: four downloads at a time into memory; each workbook is parsed as soon as its bytes arrive
all_cells, all_rows = Columns(CELL_SCHEMA), Columns(SELL_OUT_SCHEMA)
list_rows = {table: Columns(schema) for table, schema in TABLE_SCHEMAS.items()}
bytes_read = 0


def read_files(files):
    """Downloads and parses the files; a file that fails keeps the reason in its log. Returns the bytes read."""
    total = 0
    with ThreadPoolExecutor(max_workers=DOWNLOAD_THREADS) as pool:
        futures = {pool.submit(download, log["copy_path"]): (feed, log) for feed, log in files}
        for future in as_completed(futures):
            feed, log = futures[future]
            content, log["http_status"], log["download_attempts"], seconds, problem = future.result()
            log["download_seconds"] = round(seconds, 3)
            if content is None:
                log["status"], log["error_text"] = "failed", f"Download: {problem}"
                continue
            total += len(content)
            started = time.perf_counter()
            try:
                cells, rows = parse_workbook(feed, log, content)
                for part in (cells, rows):
                    part.data["folder"] = [log["folder"]] * len(part.data["folder"])
                all_cells.extend(cells)
                (list_rows[feed["table"]] if feed.get("table") else all_rows).extend(rows)
                log["status"] = "read"
            except Exception as error:  # one unreadable file stops only the read of that file
                log["status"], log["error_text"] = "failed", f"{type(error).__name__}: {error}"[:2000]
            finally:
                log["parse_seconds"] = round(time.perf_counter() - started, 3)
    return total


# A failed file that silver holds keeps its earlier rows. A failed file that silver does not hold gives way to the next file of its
# month. The failed file keeps the status "failed", so the run still ends with an error.
with timed("fetch_parse"):
    while to_read:
        bytes_read += read_files(to_read)
        following = []
        for _, log in to_read:
            others = waiting.get(id(log), [])
            if log["status"] == "failed" and others and file_key(log) not in held_files:
                others[0]["status"], waiting[id(others[0])] = "to read", others[1:]
                following.append((feed_of[id(others[0])], others[0]))
        to_read = take(following)

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

COVERED = "day counted from another file"
EDGE_DAYS = 7  # a week can cross two months; a day further outside the month of its file is a mistake and stays counted, with its warning
GAP_DAYS = 4   # more days than this without a sale separate two blocks of days of a file
STRAY_DAYS = 2  # a block of at most this many days holds wrong dates; a longer block, such as the days before a holiday, belongs to the main days


def main_days(days):
    """The first and the last day of the blocks with more than STRAY_DAYS days, or of the block with the most days when no block has more;
    more than GAP_DAYS days without a sale separate two blocks."""
    blocks = []
    for day in sorted(days):
        if blocks and (day - blocks[-1][-1]).days - 1 <= GAP_DAYS:
            blocks[-1].append(day)
        else:
            blocks.append([day])
    main = [b for b in blocks if len(b) > STRAY_DAYS] or [max(blocks, key=lambda b: (len(b), b[0]))]
    return main[0][0], main[-1][-1]


def covered_rows(table, logs):
    """`excluded_reason` of the sell-out with COVERED on each row whose day counts from another file of the same distributor.
    The days in the files decide. A file with the whole month gives every day of the month: main days from the first week to the last week, on
    15 days or more, or days in both weeks on any number of days when the name holds the same month and no "Week". Another file gives every day of its main
    days, so a day that a later file takes back stays out. A day outside gives way to every other file, so one wrong date takes no sale of
    another file away. Between two files of a day: the whole month first, then the main days, then a name without "Week", then the latest
    modification. Returns the reasons, and the days outside of each file."""
    info = {file_key(l): l for l in logs if l["feed"] == "sell_out" and l["distributor"] not in GRID_DISTRIBUTORS}
    keys, days = list(zip(table["folder"].to_pylist(), table["file_name"].to_pylist())), table["date"].to_pylist()
    reasons = [None if r == COVERED else r for r in table["excluded_reason"].to_pylist()]
    held_days = {}
    for key, day, reason in zip(keys, days, reasons):
        if key in info and day is not None and reason is None:
            month = info[key]["period"]
            last = month.replace(day=calendar.monthrange(month.year, month.month)[1])
            if month - dt.timedelta(days=EDGE_DAYS) <= day <= last + dt.timedelta(days=EDGE_DAYS):
                held_days.setdefault(key, set()).add(day)
    oldest = dt.datetime.min.replace(tzinfo=dt.timezone.utc)
    owner, outside = {}, {}
    for key, own in held_days.items():
        log, month = info[key], info[key]["period"]
        length = calendar.monthrange(month.year, month.month)[1]
        inside = {d.day for d in own if month_of(d) == month}
        monthly = not log["is_weekly"] and period_of(log["file_name"]) == month
        first, end = main_days(own)
        # Without the name of a monthly file, the main days decide, so one wrong late date makes no running file the whole month
        low, high = (min(inside), max(inside)) if monthly and inside else ((first - month).days + 1, (end - month).days + 1)
        whole = low <= 7 and high > length - 7 and (monthly or len(inside) >= 15)
        if whole:
            first, end = month, month.replace(day=length)
        claimed = {first + dt.timedelta(days=n) for n in range((end - first).days + 1)}
        if own - claimed:
            outside[key] = sorted(own - claimed)
        for day in own | claimed:
            rank = (2 if whole and day in claimed else int(day in claimed), not log["is_weekly"], log["file_modified"] or oldest, key)
            owner[(log["distributor"], day)] = max(owner.get((log["distributor"], day), rank), rank)
    return [COVERED if r is None and d in held_days.get(k, ()) and owner[(info[k]["distributor"], d)][3] != k else r
            for k, d, r in zip(keys, days, reasons)], outside


def month_totals(tables):
    """(rows, quantity) of the counted rows of each table, distributor and month."""
    totals = {}
    for name, field in (("sell_out", "quantity"), ("stock", "packs")):
        table = tables.get(name)
        if table is None:
            continue
        dates = table["date"].to_pylist() if name == "sell_out" else [None] * table.num_rows
        for distributor, period, day, excluded, blocking, quantity in zip(*(table[c].to_pylist() for c in ("distributor", "period")), dates,
                                                                          *(table[c].to_pylist() for c in ("excluded_reason", "blocking", field))):
            month = month_of(day) if day else period
            if excluded is None and not blocking and month is not None:
                rows, total = totals.get((name, distributor, month), (0, 0.0))
                totals[(name, distributor, month)] = rows + 1, total + (quantity or 0.0)
    return totals


def shrunken_months(before, after, min_share=MIN_MONTH_SHARE, least_rows=5):
    """The months that silver holds and that the new tables lose, or keep below min_share of the rows or of the quantity; a month of fewer
    than least_rows rows holds only days written by mistake."""
    found = []
    for key, (rows, quantity) in sorted(before.items(), key=str):
        new_rows, new_quantity = after.get(key, (0, 0.0))
        if rows >= least_rows and (new_rows < min_share * rows or (quantity > 0 and new_quantity < min_share * quantity)):
            found.append(f"{key[0]} {key[1]} {key[2]:%Y-%m}: rows {rows} -> {new_rows}, quantity {quantity:,.0f} -> {new_quantity:,.0f}")
    return found


# Phase 4, compare: the change check against the previous run, and the last good rows of each failed file
with timed("compare"):
    for log in file_logs:
        if log["status"] != "read":
            continue
        earlier = before.get(file_key(log))
        if earlier is None or earlier.get("rows_kept") is None:
            log["change_check"] = "new file"
            continue
        log["previous_rows_kept"], log["previous_quantity_kept"] = earlier["rows_kept"], earlier["quantity_kept"]
        same = earlier["rows_kept"] == log["rows_kept"] and abs((earlier["quantity_kept"] or 0.0) - log["quantity_kept"]) < 1e-9
        log["change_check"] = "unchanged" if same else "changed"

    sell_out_table = all_rows.table()
    cell_table = all_cells.table()
    list_tables = {table: rows.table() for table, rows in list_rows.items()}
    failed = {file_key(l): l for l in file_logs if l["status"] == "failed"}
    reused = {file_key(l) for l in file_logs if l["reused"]}

    def rows_of(name, schema, files, carried_over):
        """The rows that silver holds of the files."""
        table = held.get(name)
        if table is None or not files:
            return None
        wanted = table.filter(pc.is_in(table["file_name"], value_set=pa.array(sorted({n for _, n in files}))))
        wanted = wanted.filter(pa.array([k in files for k in zip(wanted["folder"].to_pylist(), wanted["file_name"].to_pylist())], pa.bool_()))
        return aligned(wanted, schema, carried_over) if wanted.num_rows else None

    def joined(name, table, schema):
        """The rows read in this run, the rows of the unchanged files and the last good rows of the failed files."""
        carried = rows_of(name, schema, failed, True)
        if carried is not None and name != "cell":
            for key, count in Counter(zip(carried["folder"].to_pylist(), carried["file_name"].to_pylist())).items():
                failed[key]["carried_over_rows"] = count
            for key, run_id in set(zip(zip(carried["folder"].to_pylist(), carried["file_name"].to_pylist()), carried["run_id"].to_pylist())):
                failed[key]["carried_from_run"] = run_id
            if name == "sell_out":  # the month of the rows, for the days of the file
                for key, period in set(zip(zip(carried["folder"].to_pylist(), carried["file_name"].to_pylist()), carried["period"].to_pylist())):
                    failed[key]["period"] = period or failed[key]["period"]
        return pa.concat_tables([t for t in (table, rows_of(name, schema, reused, False), carried) if t is not None])

    sell_out_table = joined("sell_out", sell_out_table, SELL_OUT_SCHEMA)
    cell_table = joined("cell", cell_table, CELL_SCHEMA)
    list_tables = {name: joined(name, table, TABLE_SCHEMAS[name]) for name, table in list_tables.items()}

    # Each day of the sell-out counts from one file
    reasons, days_outside = covered_rows(sell_out_table, file_logs)
    sell_out_table = sell_out_table.set_column(sell_out_table.schema.get_field_index("excluded_reason"), "excluded_reason",
                                               pa.array(reasons, pa.string()))
    left_out = {}  # the rows and the packs of each file on days that count from another file
    for *key, reason, packs in zip(*(sell_out_table[c].to_pylist() for c in ("folder", "file_name", "excluded_reason", "quantity"))):
        if reason == COVERED:
            rows, total = left_out.get(tuple(key), (0, 0.0))
            left_out[tuple(key)] = rows + 1, total + (packs or 0.0)

    # A month that silver holds never shrinks without a yes: the run stops before the first write, and silver keeps its tables
    shrunken = shrunken_months(month_totals(held), month_totals({"sell_out": sell_out_table, **list_tables}))
    if shrunken and not skip_month_check:
        raise RuntimeError("Month check failed, silver not written: " + "; ".join(shrunken))

    # The customs records take the one name of each manufacturer, the kept rows of a failed file included; `cell` keeps the original
    customs = list_tables["customs_import"]
    column = customs.schema.get_field_index("manufacturer_name")
    list_tables["customs_import"] = customs.set_column(
        column, customs.schema.field(column), pa.array(clean_manufacturers(customs["manufacturer_name"].to_pylist()), pa.string()))

    sell_out_table = sell_out_table.sort_by([("file_name", "ascending"), ("row_number", "ascending")])
    list_tables = {t: tb.sort_by([("file_name", "ascending"), ("row_number", "ascending")]) for t, tb in list_tables.items()}
    cell_table = cell_table.filter(cells_to_keep(cell_table["feed"].to_pylist()))
    cell_table = cell_table.sort_by([("file_name", "ascending"), ("row_number", "ascending"), ("column_number", "ascending")])

    # The sell-out takes each tax number as a number, with Contoso's corrections, and the place of each city; `cell` keeps the original tax number
    keys = list(zip(*(sell_out_table[c].to_pylist() for c in ("distributor", "file_name", "row_number"))))
    tax_no_cells = cell_table.filter(pc.and_(pc.equal(cell_table["feed"], "sell_out"), pc.equal(cell_table["field"], "tax_no")))
    tax_no_cells = dict(zip(zip(*(tax_no_cells[c].to_pylist() for c in ("distributor", "file_name", "row_number"))), tax_no_cells["value"].to_pylist()))
    tax_no_corrected = {k: as_text(c["tax_no"]["value"]) for k, c in CORRECTION_INDEX.items() if "tax_no" in c}
    correct = {r["wrong_tax_no"]: r["correct_tax_no"] for r in list_tables["tax_no_correction"].to_pylist()
               if r["excluded_reason"] is None and not r["blocking"]}
    from_silver = [k in reused or k in failed for k in zip(sell_out_table["folder"].to_pylist(), sell_out_table["file_name"].to_pylist())]
    written = as_written(keys, sell_out_table["tax_no"].to_pylist(), from_silver, tax_no_cells, tax_no_corrected)
    sell_out_table = sell_out_table.set_column(
        sell_out_table.schema.get_field_index("tax_no"), "tax_no", pa.array(retailer_numbers(written, correct), pa.int64()))
    sell_out_table = sell_out_table.append_column("place_id", pa.array(place_ids(sell_out_table["city"].to_pylist()), pa.int64()))
    buyers = list_tables["tailspin_buyer"]
    list_tables["tailspin_buyer"] = buyers.append_column("place_id", pa.array(place_ids(buyers["city"].to_pylist()), pa.int64()))

    # The plan takes the name of each distributor as the sell-out feeds write the name
    plan_rows = list_tables["plan"]
    names = [feed["distributor"] for feed in FEEDS if feed["feed"] == "sell_out"]
    list_tables["plan"] = plan_rows.set_column(
        plan_rows.schema.get_field_index("distributor"), "distributor",
        pa.array(distributor_names(plan_rows["distributor"].to_pylist(), names), pa.string()))

    # The exception list: every issue of a row read in this run is open; an issue open before and gone now is resolved;
    # the issues of a failed file keep their earlier state; a recorded correction that matched no cell is an open warning
    previous_issues = previous_issue_future.result()
    background.shutdown()
    earlier_issues = {}
    if previous_issues is not None:
        for row in with_folder("issue", previous_issues).to_pylist():
            city = row.get("city") if row["distributor"] in GRID_DISTRIBUTORS else None
            earlier_issues[(row["folder"], row["distributor"], row["file_name"], row["row_number"], city, row["issue"])] = row
    current = {}
    for row in sell_out_table.to_pylist():
        if row["carried_over"] or row["excluded_reason"] is not None or not row["issue"]:
            continue
        for issue in row["issue"].split("; "):
            # a grid row holds one sale for each city, so the city belongs to the key of an issue of a grid feed
            city = row["city"] if row["distributor"] in GRID_DISTRIBUTORS else None
            key = (row["folder"], row["distributor"], row["file_name"], row["row_number"], city, issue)
            current[key] = {
                "folder": row["folder"],
                "distributor": row["distributor"], "file_name": row["file_name"], "sheet": row["sheet"],
                "row_number": row["row_number"], "issue": issue, "severity": "blocking" if is_blocking(issue, row["distributor"]) else "warning",
                "date": row["date"], "product_code": row["product_code"], "product_name": row["product_name"], "city": row["city"],
                "quantity": row["quantity"], "document_no": row["document_no"],
            }
    for table_name, table in list_tables.items():
        for row in table.to_pylist():
            if row["carried_over"] or row["excluded_reason"] is not None or not row["issue"]:
                continue
            # a list table belongs to the owner of its feed; a stock row names its own distributor
            owner = LIST_OWNERS.get(table_name) or row["distributor"]
            for issue in row["issue"].split("; "):
                current[(row["folder"], owner, row["file_name"], row["row_number"], None, issue)] = {
                    "folder": row["folder"],
                    "distributor": owner, "file_name": row["file_name"], "sheet": row["sheet"], "row_number": row["row_number"],
                    "issue": issue, "severity": "blocking" if is_blocking(issue, owner) else "warning",
                    "product_code": row.get("product_code"), "product_name": row.get("product_name"), "quantity": row.get("packs"),
                }
    for key, correction in CORRECTION_INDEX.items():
        for field in correction:
            if key + (field,) not in APPLIED_CORRECTIONS:
                issue = f"correction not applied: {field}"
                current[(None, *key, None, issue)] = {"distributor": key[0], "file_name": key[1], "sheet": None, "row_number": key[2],
                                           "issue": issue, "severity": "warning"}
    issue_rows = []
    for key, row in current.items():
        earlier = earlier_issues.get(key)
        first_seen = earlier["first_seen"] if earlier is not None and earlier["status"] == "open" else RUN_TIME
        issue_rows.append({**row, "status": "open", "first_seen": first_seen, "last_seen": RUN_TIME, "resolved_at": None, "run_id": RUN_ID})
    for key, earlier in earlier_issues.items():
        if key in current:
            continue
        if (key[0], key[2]) not in failed and earlier["status"] == "open":
            earlier = {**earlier, "status": "resolved", "resolved_at": RUN_TIME, "run_id": RUN_ID}
        issue_rows.append(earlier)
    issue_table = pa.Table.from_pylist(
        [{name: row.get(name) for name in ISSUE_SCHEMA.names} for row in issue_rows], schema=ISSUE_SCHEMA
    ).sort_by([("status", "ascending"), ("severity", "ascending"), ("file_name", "ascending"), ("row_number", "ascending")])

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Phase 5, write: cell and sell_out in parallel, then the file log, then the run log; the logs describe the data written before them
def write(table_name, table, mode="overwrite"):
    write_deltalake(f"{TARGET_ROOT}/{table_name}", table, mode=mode,
                    schema_mode="overwrite" if mode == "overwrite" else None, storage_options=storage_options())


with timed("write"):
    # An empty file log during the writes: a run that breaks off here makes the next run read every file again
    write("file_log", FILE_LOG_SCHEMA.empty_table())
    with ThreadPoolExecutor(max_workers=3 + len(list_tables)) as pool:
        for future in [pool.submit(write, "cell", cell_table), pool.submit(write, "sell_out", sell_out_table),
                       pool.submit(write, "issue", issue_table)] + [pool.submit(write, t, tb) for t, tb in list_tables.items()]:
            future.result()
    write("file_log", pa.Table.from_pylist(file_logs, schema=FILE_LOG_SCHEMA))

failed_files = sorted(l["file_name"] for l in file_logs if l["status"] == "failed")
run_row = {
    "run_id": RUN_ID, "run_time": RUN_TIME, "files_listed": len(file_logs),
    "files_read": sum(1 for l in file_logs if l["status"] == "read" and not l["reused"]), "files_failed": len(failed_files),
    "sell_out_rows": sell_out_table.num_rows, "cell_rows": cell_table.num_rows, "bytes_read": bytes_read,
    "token_refreshes": TOKEN.refreshes,
    **{f"{phase}_seconds": round(TIMINGS.get(phase, 0.0), 3) for phase in ("import", "setup", "list", "plan", "fetch_parse", "compare", "write")},
    "download_seconds_sum": round(sum(l["download_seconds"] or 0.0 for l in file_logs), 3),
    "parse_seconds_sum": round(sum(l["parse_seconds"] or 0.0 for l in file_logs), 3),
    "code_seconds": round(time.perf_counter() - CODE_START, 3),
    "outcome": "failed files" if failed_files else "succeeded",
}
write("run_log", pa.Table.from_pylist([run_row], schema=RUN_LOG_SCHEMA), mode="append")

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# Phase 6, outcome: one line per file and the run; the run fails after the write when a file failed
for log in sorted(file_logs, key=lambda l: (l["distributor"] or "", l["file_name"])):
    print(
        f"{log['distributor'] or '':6} {log['file_name'][:45]:45} {log['status']:10} http {log['http_status']} "
        f"attempts {log['download_attempts']} download {log['download_seconds']}s parse {log['parse_seconds']}s "
        f"kept {log['rows_kept']:>5} qty {log['quantity_kept']:>9,.0f} {log['change_check'] or ''} "
        f"issues [{log['issue_counts'] or ''}] {log['superseded_by'] or ''} {log['error_text'] or ''}"
    )
for log in file_logs:
    if log["name_warning"]:
        print(f"CHECK THE NAME {log['folder']}/{log['file_name']}: {log['name_warning']}")
    if file_key(log) in days_outside:
        print(f"CHECK THE DAYS {log['folder']}/{log['file_name']}: far from the other days of the file: "
              + ", ".join(f"{d:%Y-%m-%d}" for d in days_outside[file_key(log)]))
    if file_key(log) in left_out:
        rows, packs = left_out[file_key(log)]
        print(f"LEFT OUT {log['folder']}/{log['file_name']}: {rows} rows, {packs:,.0f} packs, on days counted from another file")
print({k: v for k, v in run_row.items() if k.endswith("_seconds") or k.endswith("_sum")})
open_issues = Counter((r["severity"], r["issue"]) for r in issue_table.to_pylist() if r["status"] == "open")
print("open issues:", dict(open_issues), "| resolved in this run:",
      sum(1 for r in issue_table.to_pylist() if r["status"] == "resolved" and r["resolved_at"] == RUN_TIME))

# Open blocking issues do not fail the run: the rows stay out of gold and the exception list names them. A failed file fails it.
if failed_files:
    raise RuntimeError(f"{len(failed_files)} file(s) not read: {', '.join(failed_files)}")

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }
