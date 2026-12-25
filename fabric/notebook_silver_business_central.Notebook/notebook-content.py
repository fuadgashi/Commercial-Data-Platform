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

# # notebook_silver_business_central
# Builds the silver layer of Business Central: one silver table in the schema `business_central` for each of the 11 bronze tables in TABLES.
# Each silver table keeps every row of its bronze table, keeps only the columns in TABLES, renames each column to lowercase with
# underscores and casts each column to the type in TABLES.
# The workspace and the Lakehouses come from the Variable library `variables`.
# The run reads every bronze table before writing any silver table, writes nothing when a bronze table is empty, and overwrites
# each silver table.
# A bronze table with a Delta feature that the run cannot read correctly, such as deletion vectors, stops the run.
# After the writes, the run appends one row per table to `run_log` in the schema: run id, run time, bronze version read, rows.
# The parameter compare lets a builder compare each new table with the current silver table: the run writes the result to
# Files/compare/<schema>.txt of the silver Lakehouse, and when a table differs, the run fails and writes no table.


# PARAMETERS CELL ********************

# Set compare to True to fail the run and write nothing when a new table differs from the current silver table.
compare = False

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# TABLES: silver table -> (bronze table, [(bronze column, silver column, type)])
TABLES = {
    "customer": ("customer", [
        ("No_", "customer_no", "string"),
        ("Name", "name", "string"),
        ("City", "city", "string"),
        ("Customer Posting Group", "customer_posting_group", "string"),
    ]),
    "item": ("item", [
        ("No_", "item_no", "string"),
        ("Description", "description", "string"),
        ("Product Family", "product_family", "string"),
        ("Inventory Posting Group", "inventory_posting_group", "string"),
        ("VAT Prod_ Posting Group", "vat_prod_posting_group", "string"),
        ("Unit Price", "unit_price", "float64"),
        ("Unit Cost", "unit_cost", "float64"),
        ("Profit _", "profit_percent", "float64"),
    ]),
    "sales_invoice_header": ("sales_invoice_header", [
        ("No_", "document_no", "string"),
        ("Type", "type", "string"),
        ("Prices Including VAT", "prices_including_vat", "int16"),
    ]),
    "sales_invoice_line": ("sales_invoice_line", [
        ("Document No_", "document_no", "string"),
        ("Line No_", "line_no", "int32"),
        ("Posting Date", "posting_date", "date32"),
        ("Sell-to Customer No_", "sell_to_customer_no", "string"),
        ("Type", "type", "int32"),
        ("No_", "no", "string"),
        ("Quantity", "quantity", "float64"),
        ("Unit Price", "unit_price", "float64"),
        ("Amount", "amount", "float64"),
        ("VAT _", "vat_percent", "float64"),
    ]),
    "sales_cr_memo_header": ("sales_cr_memo_header", [
        ("No_", "document_no", "string"),
        ("Type", "type", "string"),
        ("Prices Including VAT", "prices_including_vat", "int16"),
        ("Applies-to Doc_ Type", "applies_to_doc_type", "int32"),
        ("Applies-to Doc_ No_", "applies_to_doc_no", "string"),
    ]),
    "sales_cr_memo_line": ("sales_cr_memo_line", [
        ("Document No_", "document_no", "string"),
        ("Line No_", "line_no", "int32"),
        ("Posting Date", "posting_date", "date32"),
        ("Sell-to Customer No_", "sell_to_customer_no", "string"),
        ("Type", "type", "int32"),
        ("No_", "no", "string"),
        ("Description", "description", "string"),
        ("Quantity", "quantity", "float64"),
        ("Unit Price", "unit_price", "float64"),
        ("Amount", "amount", "float64"),
        ("VAT _", "vat_percent", "float64"),
    ]),
    "value_entry": ("value_entry", [
        ("Document No_", "document_no", "string"),
        ("Document Line No_", "document_line_no", "int32"),
        ("Document Type", "document_type", "int32"),
        ("Item Ledger Entry Type", "item_ledger_entry_type", "int32"),
        ("Cost Amount (Actual)", "cost_amount_actual", "float64"),
    ]),
    "cust_ledger_entry": ("cust_ledger_entry", [
        ("Entry No_", "entry_no", "int32"),
        ("Customer No_", "customer_no", "string"),
        ("Posting Date", "posting_date", "date32"),
        ("Document Type", "document_type", "int32"),
        ("Document No_", "document_no", "string"),
        ("External Document No_", "external_document_no", "string"),
        ("Bal_ Account Type", "bal_account_type", "int32"),
        ("Reversed", "reversed", "int16"),
    ]),
    "detailed_cust_ledg_entry": ("detailed_cust_ledg_entry", [
        ("Cust_ Ledger Entry No_", "cust_ledger_entry_no", "int32"),
        ("Customer No_", "customer_no", "string"),
        ("Entry Type", "entry_type", "int32"),
        ("Amount (LCY)", "amount_lcy", "float64"),
        ("Credit Amount (LCY)", "credit_amount_lcy", "float64"),
        ("Posting Date", "posting_date", "date32"),
    ]),
    "item_ledger_entry": ("item_ledger_entry", [
        ("Item No_", "item_no", "string"),
        ("Location Code", "location_code", "string"),
        ("Quantity", "quantity", "float64"),
        ("Posting Date", "posting_date", "date32"),
        ("Lot No_", "lot", "string"),
        ("Best Before", "expiry_date", "date32"),
        ("Remaining Quantity", "remaining_quantity", "float64"),
        ("Open", "open", "int16"),
    ]),
    "vat_posting_setup": ("vat_posting_setup", [
        ("VAT Bus_ Posting Group", "vat_bus_posting_group", "string"),
        ("VAT Prod_ Posting Group", "vat_prod_posting_group", "string"),
        ("VAT _", "vat_percent", "float64"),
    ]),
}

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

import datetime as dt
import time
import uuid

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs
from deltalake import DeltaTable, write_deltalake
from deltalake.fs import DeltaStorageHandler

import notebookutils

STARTED = time.perf_counter()
RUN_ID = str(uuid.uuid4())
RUN_TIME = dt.datetime.now(dt.timezone.utc)
SCHEMA = "business_central"
variables = notebookutils.variableLibrary.getLibrary("variables")
WORKSPACE_ID = variables.workspace_id
BRONZE_ID = variables.bronze_lakehouse_id
SILVER_ID = variables.silver_lakehouse_id
ONELAKE = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com"
ARROW = {"int16": pa.int16(), "int32": pa.int32(), "int64": pa.int64(), "float64": pa.float64(), "string": pa.string(),
         "date32": pa.date32()}


def storage_options():
    return {"bearer_token": notebookutils.credentials.getToken("storage"), "use_fabric_endpoint": "true"}


def silver_path(name):
    """The path of the silver table `name` in the schema."""
    return f"{ONELAKE}/{SILVER_ID}/Tables/{SCHEMA}/{name}"


def read_bronze(path, names):
    """The bronze columns `names` and the version read; a table with column mapping is read by the physical names in its schema."""
    table = DeltaTable(path, storage_options=storage_options())
    protocol = table.protocol()
    if protocol.min_reader_version == 1:
        return table.to_pyarrow_table(columns=names), table.version()
    # deltalake reads the log of a column-mapped table but not its data: read the current files by their physical column names.
    # This holds only when column mapping by name is the one reader feature; any other feature, such as deletion vectors,
    # changes which rows are current, so the run stops instead of returning wrong rows.
    features = set(getattr(protocol, "reader_features", None) or [])
    mode = table.metadata().configuration.get("delta.columnMapping.mode")
    if mode != "name" or protocol.min_reader_version > 3 or (protocol.min_reader_version == 3 and features != {"columnMapping"}):
        raise RuntimeError(f"Bronze table {path} needs reader version {protocol.min_reader_version} with features "
                           f"{sorted(features)} and column mapping {mode}; the run reads only column mapping by name")
    physical = {f.name: f.metadata.get("delta.columnMapping.physicalName", f.name) for f in table.schema().fields}
    filesystem = pafs.PyFileSystem(DeltaStorageHandler(table.table_uri, storage_options()))
    data = ds.dataset(table.files(), format="parquet", filesystem=filesystem).to_table(columns=[physical[n] for n in names])
    return data.rename_columns(names), table.version()


def build(bronze_table, columns):
    """The silver table: the bronze columns in TABLES, renamed and cast; and the bronze version read."""
    path = f"{ONELAKE}/{BRONZE_ID}/Tables/{SCHEMA}/{bronze_table}"
    source, version = read_bronze(path, [c for c, _, _ in columns])
    arrays = [cast(source.column(c), ARROW[t]) for c, _, t in columns]
    return pa.Table.from_arrays(arrays, schema=pa.schema([(d, ARROW[t]) for _, d, t in columns])), version


RUN_LOG_SCHEMA = pa.schema([("run_id", pa.string()), ("run_time", pa.timestamp("us", tz="UTC")), ("table_name", pa.string()),
                            ("bronze_version", pa.int64()), ("rows", pa.int64()), ("code_seconds", pa.float64())])


def cast(column, target):
    """The column as the target type; a decimal goes through its exact text, so a number is the nearest float, as in
    Power Query; a timestamp keeps its date."""
    if pa.types.is_decimal(column.type):
        return pc.cast(pc.cast(column, pa.string()), target)
    return pc.cast(column, target, safe=not pa.types.is_timestamp(column.type))


def differences(new, current, tolerance=1e-12):
    """How the new table differs from the current table: an empty list when both hold the same rows, in any order;
    otherwise the differing columns, each with the number of differing values. A float counts as equal when it differs
    by at most `tolerance` of its size, because two engines can convert the same decimal one step apart in the last digit."""
    if new.column_names != current.column_names:
        return [f"columns {current.column_names} -> {new.column_names}"]
    if new.num_rows != current.num_rows:
        return [f"rows {current.num_rows} -> {new.num_rows}"]
    try:
        current = current.cast(new.schema)
    except (pa.ArrowInvalid, pa.ArrowNotImplementedError) as error:
        return [f"types: {error}"]
    keys = [(c, "ascending") for c in new.column_names]
    new, current = new.sort_by(keys), current.sort_by(keys)
    found = []
    for c in new.column_names:
        a, b = new.column(c), current.column(c)
        if pa.types.is_floating(a.type):
            size = pc.max_element_wise(pc.max_element_wise(pc.abs(a), pc.abs(b)), 1.0)
            close = pc.less_equal(pc.abs(pc.subtract(a, b)), pc.multiply(size, tolerance))
        else:
            close = pc.equal(a, b)
        same = pc.or_(pc.fill_null(close, False), pc.and_(pc.is_null(a), pc.is_null(b)))
        count = pc.sum(pc.invert(same)).as_py() or 0
        if count:
            found.append(f"{c} {count}")
    return found

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# RUN: read every bronze table, check, then overwrite the silver tables, then report
built = {name: build(bronze, columns) for name, (bronze, columns) in TABLES.items()}
tables = {name: table for name, (table, _) in built.items()}
empty = [name for name, table in tables.items() if table.num_rows == 0]
if empty:
    raise RuntimeError("Bronze table empty, silver not written: " + ", ".join(empty))
if compare:
    found = {name: differences(table, DeltaTable(silver_path(name), storage_options=storage_options()).to_pyarrow_table())
             for name, table in tables.items()}
    report = "\n".join(f"{name}: {'differs: ' + ', '.join(f) if f else 'equal'}" for name, f in found.items())
    notebookutils.fs.put(f"{ONELAKE}/{SILVER_ID}/Files/compare/{SCHEMA}.txt", report, True)
    differing = {name: f for name, f in found.items() if f}
    if differing:
        raise RuntimeError("Compare failed, silver not written; tables that differ: "
                           + "; ".join(f"{name}: {', '.join(f)}" for name, f in differing.items()))
    print("compare: every table equals the current silver table")
for name, table in tables.items():
    write_deltalake(silver_path(name), table, mode="overwrite", schema_mode="overwrite", storage_options=storage_options())
    print(name, "| rows", table.num_rows)
seconds = round(time.perf_counter() - STARTED, 3)
log = [{"run_id": RUN_ID, "run_time": RUN_TIME, "table_name": name, "bronze_version": version, "rows": table.num_rows,
        "code_seconds": seconds} for name, (table, version) in built.items()]
write_deltalake(silver_path("run_log"), pa.Table.from_pylist(log, schema=RUN_LOG_SCHEMA), mode="append",
                storage_options=storage_options())
print("seconds", seconds)

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }
