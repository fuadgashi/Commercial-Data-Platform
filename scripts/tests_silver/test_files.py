"""Unit tests for the choice of the files of notebook_silver_sharepoint: weekly and monthly files, broken files, file names, the month
check and the reuse of unchanged files. The tests run the whole Notebook on invented workbooks, with the Lakehouse held in memory.
No network, no Fabric."""

import contextlib
import datetime as dt
import hashlib
import io
import sys
import types
import unittest
import urllib.parse
from pathlib import Path
from unittest import mock

import openpyxl
import pyarrow as pa

REPO = Path(__file__).resolve().parents[2]
NOTEBOOK = REPO / "fabric/notebook_silver_sharepoint.Notebook/notebook-content.py"
DOWNLOAD = "def download(path):"  # the test download goes in front of this line of the Notebook

ADATUM, PROSEWARE, STOCK_NOVEMBER, STOCK_OCTOBER = "Adatum", "Proseware", "Depot Stock/30.11.2026", "Depot Stock/31.10.2026"
FOLDERS = ["Tailspin", "Litware", "Fabrikam", ADATUM, PROSEWARE, "Depot Stock", "TaxNoCorrections", "TailspinTaxNo", "Plan",
           "Promotions", "Customs"]
FILE_VERSION = pa.schema([
    ("folder", pa.string()), ("file_name", pa.string()), ("file_size", pa.int64()), ("copy_path", pa.string()),
    ("file_modified", pa.timestamp("us", tz="UTC")), ("is_current", pa.bool_()), ("missing_since", pa.timestamp("us", tz="UTC"))])


class NotFound(Exception):
    """Stands for the error of deltalake for a missing table."""


class Exit(Exception):
    """Stands for the end of the run by notebookutils.notebook.exit."""


def workbook(sheet, rows):
    book = openpyxl.Workbook()
    book.active.title = sheet
    for row in rows:
        book.active.append(row)
    content = io.BytesIO()
    book.save(content)
    return content.getvalue()


def sales(*days, packs=10):
    """A workbook of Adatum with one sale of ten packs on each day, given as (month, day) of 2026."""
    return workbook("Export", [["Date", "Item Name", "Quantity", "City"]]
                    + [[dt.datetime(2026, m, d), "Product", packs, "NORTHPORT"] for m, d in days])


def december(first, last):
    return sales(*((12, d) for d in range(first, last + 1)))


def stock(packs):
    return workbook("Stock", [["Product", "Stock"], ["Product 1", packs], ["Product 2", packs]])


WEEK_1, WEEK_2, WEEK_3, DECEMBER = december(1, 7), december(8, 14), december(15, 21), december(1, 31)
NOVEMBER = sales(*((11, d) for d in range(1, 31)))
BROKEN = workbook("Other", [["no header"]])
FILE_1, FILE_2, FILE_3 = ((ADATUM, f"202612 Adatum Week {n}.xlsx", 7 * n, w) for n, w in ((1, WEEK_1), (2, WEEK_2), (3, WEEK_3)))
MONTH = (ADATUM, "202612 Adatum.xlsx", 25, DECEMBER)


class Files(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = NOTEBOOK.read_text(encoding="utf-8")
        if source.count(DOWNLOAD) != 1:
            raise RuntimeError("the Notebook holds no function download or more than one")
        cls.code = compile(source.replace(DOWNLOAD, "http_get = test_http_get\n\n\n" + DOWNLOAD), str(NOTEBOOK), "exec")

    def setUp(self):
        self.tables, self.contents, self.opened, self.fail_write = {}, {}, 0, None

    def modules(self):
        """The packages of Fabric that the Notebook imports, on the tables in memory."""
        test = self

        class DeltaTable:
            def __init__(self, path, storage_options=None):
                self.name = path.split("/Tables/")[1]
                if self.name not in test.tables:
                    raise NotFound(path)

            def to_pyarrow_table(self, columns=None):
                return test.tables[self.name]

        def write_deltalake(path, table, mode="overwrite", **_):
            name = path.split("/Tables/")[1]
            if test.fail_write == name:
                raise RuntimeError("write broke off")
            test.tables[name] = pa.concat_tables([test.tables[name], table]) if mode == "append" and name in test.tables else table

        def leave(message):
            raise Exit(message)

        deltalake, errors, utils = (types.ModuleType(n) for n in ("deltalake", "deltalake.exceptions", "notebookutils"))
        deltalake.DeltaTable, deltalake.write_deltalake, errors.TableNotFoundError = DeltaTable, write_deltalake, NotFound
        library = types.SimpleNamespace(workspace_id="w", bronze_lakehouse_id="b", silver_lakehouse_id="s")
        utils.variableLibrary = types.SimpleNamespace(getLibrary=lambda name: library)
        utils.credentials = types.SimpleNamespace(getToken=lambda audience: "none")
        utils.fs = types.SimpleNamespace(ls=lambda path: [])
        utils.notebook = types.SimpleNamespace(exit=leave)
        return {"deltalake": deltalake, "deltalake.exceptions": errors, "notebookutils": utils}

    def http_get(self, url, token, timeout):
        self.opened += 1
        return 200, {}, self.contents[urllib.parse.unquote(url.split("/Files/")[1])]

    def load(self, *files, **parameters):
        """One run of the Notebook on the files (folder, name, day of the modification, content).
        Returns "ok", "nothing new" or the text of the error."""
        rows = [{"folder": f, "file_name": "x", "copy_path": "-", "is_current": False} for f in FOLDERS]
        self.contents, self.opened = {}, 0
        for folder, name, day, content in files:
            path = f"{folder}/{name}/{hashlib.sha256(content).hexdigest()[:8]}"
            self.contents[path] = content
            rows.append({"folder": folder, "file_name": name, "file_size": len(content), "copy_path": path, "is_current": True,
                         "file_modified": dt.datetime(2026, 12, 1, tzinfo=dt.timezone.utc) + dt.timedelta(days=day)})
        self.tables["sharepoint/file_version"] = pa.Table.from_pylist(
            [{n: row.get(n) for n in FILE_VERSION.names} for row in rows], schema=FILE_VERSION)
        code = self.code
        if parameters:
            source = NOTEBOOK.read_text(encoding="utf-8").replace(DOWNLOAD, "http_get = test_http_get\n\n\n" + DOWNLOAD)
            for name, value in parameters.items():
                self.assertEqual(source.count(f"\n{name} = False\n"), 1)
                source = source.replace(f"\n{name} = False\n", f"\n{name} = {value}\n")
            code = compile(source, str(NOTEBOOK), "exec")
        with mock.patch.dict(sys.modules, self.modules()), contextlib.redirect_stdout(io.StringIO()) as output:
            try:
                exec(code, {"__name__": "notebook", "test_http_get": self.http_get})
                result = "ok"
            except Exit:
                result = "nothing new"
            except RuntimeError as error:
                result = str(error)
        self.output = output.getvalue()
        return result

    def counted(self, table="sell_out", field="quantity"):
        """The packs that the gold layer reads."""
        return sum(r[field] or 0 for r in self.tables[f"sharepoint/{table}"].to_pylist() if r["excluded_reason"] is None and not r["blocking"])

    def stock_packs(self):
        return self.counted("stock", "packs")

    def log(self, name):
        return next(r for r in self.tables["sharepoint/file_log"].to_pylist() if r["file_name"] == name)


class WeeklyAndMonthly(Files):
    def test_weekly_files_add_up_until_the_monthly_file_replaces_them(self):
        for files, packs in (([FILE_1], 70), ([FILE_1, FILE_2], 140), ([FILE_1, FILE_2, FILE_3], 210),
                             ([FILE_1, FILE_2, FILE_3, MONTH], 310)):
            self.assertEqual(self.load(*files), "ok")
            self.assertEqual(self.counted(), packs)

    def test_a_weekly_file_saved_again_never_replaces_the_month(self):
        self.load(FILE_1, MONTH)
        self.assertEqual(self.load((ADATUM, FILE_1[1], 28, WEEK_1), MONTH), "ok")
        self.assertEqual(self.counted(), 310)

    def test_running_files_of_the_month_so_far_count_each_day_once(self):
        self.load(FILE_1, (ADATUM, FILE_2[1], 14, december(1, 14)))
        self.assertEqual(self.counted(), 140)

    def test_a_day_that_a_later_running_file_takes_back_leaves_the_figures(self):
        later = sales(*((12, d) for d in range(1, 15) if d != 3))
        self.load(FILE_1)
        self.assertEqual(self.load(FILE_1, (ADATUM, FILE_2[1], 14, later)), "ok")
        self.assertEqual(self.counted(), 130)

    def test_an_earlier_running_file_saved_again_keeps_the_later_days(self):
        later = (ADATUM, FILE_2[1], 14, december(1, 14))
        self.load(FILE_1, later)
        self.assertEqual(self.load((ADATUM, FILE_1[1], 20, WEEK_1), later), "ok")
        self.assertEqual(self.counted(), 140)

    def test_no_row_of_a_covered_day_is_deleted(self):
        self.load(FILE_1, MONTH)
        rows = self.tables["sharepoint/sell_out"].to_pylist()
        self.assertEqual(len(rows), 38)
        self.assertEqual({r["file_name"] for r in rows if r["excluded_reason"]}, {FILE_1[1]})

    def test_a_week_over_two_months_counts_each_day_once(self):
        week = sales((11, 29), (11, 30), *((12, d) for d in range(1, 7)))
        self.load((ADATUM, "202611 Adatum.xlsx", 3, NOVEMBER), (ADATUM, FILE_1[1], 7, week))
        self.assertEqual(self.counted(), 300 + 60)

    def test_a_date_far_outside_the_month_stays_counted_with_a_warning(self):
        self.load((ADATUM, "202611 Adatum.xlsx", 3, NOVEMBER), (*MONTH[:3], sales(*((12, d) for d in range(1, 32)), (11, 5))))
        self.assertEqual(self.counted(), 300 + 310 + 10)
        self.assertIn("date outside period", self.log(MONTH[1])["issue_counts"])

    def test_a_stray_day_never_takes_the_sales_of_another_file(self):
        def week_2(*extra):
            return ADATUM, FILE_2[1], 14, sales(*((12, d) for d in range(8, 15)), *extra)
        late_week_1 = (ADATUM, FILE_1[1], 20, sales(*((12, d) for d in range(1, 8)), (12, 20)))
        november = (ADATUM, "202611 Adatum.xlsx", 3, NOVEMBER)
        for files, packs in (([FILE_1, week_2((12, 1))], 140),  # week 1 gives 1 December, so the stray sale waits for the monthly file
                             ([FILE_1, week_2((11, 28))], 150), ([late_week_1, week_2()], 150),
                             ([november, FILE_1, week_2((11, 28))], 300 + 140)):
            self.setUp()
            self.assertEqual(self.load(*files), "ok")
            self.assertEqual(self.counted(), packs)
            self.assertEqual(self.output.count("CHECK THE DAYS"), 1)

    def test_a_wrong_late_date_never_makes_a_running_file_the_whole_month(self):
        first = (ADATUM, FILE_1[1], 17, sales(*((12, d) for d in range(1, 18)), (12, 30)))
        self.load(first)
        self.assertEqual(self.load(first, (ADATUM, FILE_2[1], 24, december(1, 24))), "ok")
        self.assertEqual(self.counted(), 250)  # 24 days, and the wrong date until a later file gives 30 December
        self.assertIn(f"CHECK THE DAYS {ADATUM}/{FILE_1[1]}", self.output)

    def test_days_without_a_sale_split_no_running_file(self):
        later = sales(*((12, d) for d in (1, 2, 4, 5, *range(12, 20))))  # no sale from 6 to 11 December, and 3 December taken back
        self.load((ADATUM, FILE_1[1], 5, december(1, 5)), (ADATUM, FILE_2[1], 19, later))
        self.assertEqual(self.counted(), 120)
        self.assertNotIn("CHECK THE DAYS", self.output)

    def test_a_monthly_file_with_few_days_replaces_the_running_files(self):
        few = sales(*((12, d) for d in range(3, 31, 3)))
        self.load(FILE_1, (*MONTH[:3], few))
        self.assertEqual(self.counted(), 100)
        self.assertIn(f"LEFT OUT {ADATUM}/{FILE_1[1]}: 7 rows, 70 packs", self.output)
        self.assertNotIn("CHECK THE DAYS", self.output)

    def test_a_file_of_one_week_without_the_word_week_never_replaces_the_month(self):
        self.load(FILE_1, (ADATUM, "202612 Adatum.xlsx", 14, WEEK_2))
        self.assertEqual(self.counted(), 140)


class BrokenFiles(Files):
    def test_a_broken_monthly_file_leaves_the_weekly_files_counted(self):
        self.load(FILE_1, FILE_2, FILE_3)
        for _ in range(2):
            self.assertIn("not read", self.load(FILE_1, FILE_2, FILE_3, (*MONTH[:3], BROKEN)))
            self.assertEqual(self.counted(), 210)
        self.assertEqual(self.load(FILE_1, FILE_2, FILE_3, (*MONTH[:2], 26, DECEMBER)), "ok")
        self.assertEqual(self.counted(), 310)

    def test_a_broken_file_under_a_new_name_leaves_the_month(self):
        self.load(MONTH)
        self.assertIn("not read", self.load(MONTH, (ADATUM, "202612 Adatum v2.xlsx", 27, BROKEN)))
        self.assertEqual(self.counted(), 310)

    def test_a_file_that_breaks_later_keeps_its_last_good_rows(self):
        self.load(FILE_1, FILE_2)
        for _ in range(2):
            self.assertIn("not read", self.load(FILE_1, (*FILE_2[:2], 20, BROKEN)))
            self.assertEqual(self.counted(), 140)
        self.assertEqual(self.log(FILE_2[1])["carried_over_rows"], 7)

    def test_a_stock_file_name_in_two_folders_never_counts_twice(self):
        november, october = (STOCK_NOVEMBER, "Adatum.xlsx", 1, stock(100)), (STOCK_OCTOBER, "Adatum.xlsx", 1, stock(50))
        self.load(november, october)
        self.assertEqual(self.stock_packs(), 300)
        for _ in range(2):
            self.assertIn("not read", self.load(november, (*october[:2], 2, BROKEN)))
            self.assertEqual(self.stock_packs(), 300)

    def test_a_broken_stock_file_gives_way_to_the_earlier_file_of_the_month(self):
        self.assertIn("not read", self.load((STOCK_NOVEMBER, "Adatum.xlsx", 1, stock(100)), (STOCK_NOVEMBER, "Adatum new.xlsx", 2, BROKEN)))
        self.assertEqual(self.stock_packs(), 200)


class FileNames(Files):
    def test_a_misspelt_week_still_adds_up(self):
        self.load(FILE_1, (ADATUM, "202612 Adatum Wek 2.xlsx", 14, WEEK_2))
        self.assertEqual(self.counted(), 140)

    def test_an_unreadable_month_in_the_name_comes_from_the_days(self):
        self.assertEqual(self.load((ADATUM, "2026l2 Adatum.xlsx", 25, DECEMBER)), "ok")
        self.assertEqual(self.counted(), 310)
        self.assertIn("CHECK THE NAME Adatum/2026l2 Adatum.xlsx", self.output)

    def test_a_wrong_month_in_the_name_never_touches_the_other_month(self):
        self.load((ADATUM, "202611 Adatum.xlsx", 3, NOVEMBER), (ADATUM, "202611 Adatum Week 1.xlsx", 7, WEEK_1))
        self.assertEqual(self.counted(), 300 + 70)
        self.assertEqual(self.log("202611 Adatum Week 1.xlsx")["period"], dt.date(2026, 12, 1))

    def test_a_monthly_file_sent_twice_with_one_letter_changed_counts_once(self):
        self.load(MONTH, (ADATUM, "202612 Adatumm.xlsx", 26, DECEMBER))
        self.assertEqual(self.counted(), 310)

    def test_a_renamed_file_keeps_the_month(self):
        self.load(MONTH)
        self.assertEqual(self.load((ADATUM, "202612 Adatumm.xlsx", 25, DECEMBER)), "ok")
        self.assertEqual(self.counted(), 310)

    def test_a_misspelt_distributor_of_a_stock_file_is_found_with_a_warning(self):
        self.assertEqual(self.load((STOCK_NOVEMBER, "Adatumm.xlsx", 1, stock(100))), "ok")
        self.assertEqual(self.stock_packs(), 200)
        self.assertIn("CHECK THE NAME", self.output)

    def test_a_stock_file_name_close_to_no_distributor_fails(self):
        self.assertIn("not read", self.load((STOCK_NOVEMBER, "Depot.xlsx", 1, stock(100))))

    def test_a_grid_file_without_a_month_in_the_name_fails(self):
        self.assertIn("not read", self.load((PROSEWARE, "Proseware.xlsx", 1, BROKEN)))
        self.assertIn("gives no month", self.log("Proseware.xlsx")["error_text"])


class MonthCheck(Files):
    def test_a_deleted_month_stops_the_run_before_the_first_write(self):
        self.load(MONTH)
        before = dict(self.tables)
        self.assertIn("Month check failed", self.load())
        self.assertEqual([n for n in before if n != "sharepoint/file_version" and self.tables[n] is not before[n]], [])

    def test_a_smaller_month_stops_the_run_and_a_small_correction_does_not(self):
        self.load(MONTH)
        self.assertIn("Month check failed", self.load((*MONTH[:2], 26, december(1, 27))))
        self.assertEqual(self.load((*MONTH[:2], 26, december(1, 30))), "ok")

    def test_a_confirmed_drop_passes(self):
        self.load(MONTH)
        self.assertEqual(self.load(FILE_1, skip_month_check=True), "ok")
        self.assertEqual(self.counted(), 70)


class Reuse(Files):
    def test_a_run_without_a_new_file_opens_no_file_and_writes_only_the_run_log(self):
        self.load(FILE_1, FILE_2)
        before = dict(self.tables)
        self.assertEqual(self.load(FILE_1, FILE_2), "nothing new")
        self.assertEqual(self.opened, 0)
        self.assertEqual({n for n in before if self.tables[n] is not before[n]}, {"sharepoint/file_version", "sharepoint/run_log"})

    def test_only_a_new_or_changed_file_is_opened(self):
        self.load(FILE_1, FILE_2)
        self.load(FILE_1, FILE_2, FILE_3)
        self.assertEqual((self.opened, self.counted()), (1, 210))
        self.load(FILE_1, FILE_2, (*FILE_3[:2], 22, sales(*((12, d) for d in range(15, 22)), packs=11)))
        self.assertEqual((self.opened, self.counted()), (1, 217))

    def test_reused_rows_equal_the_rows_of_a_full_read(self):
        def rows(name):
            return [{k: v for k, v in r.items() if k != "run_id"} for r in self.tables[f"sharepoint/{name}"].to_pylist()]
        self.load(FILE_1, FILE_2)
        self.load(FILE_1, FILE_2, MONTH)
        reused = {n: rows(n) for n in ("sell_out", "cell")}
        self.assertEqual(self.load(FILE_1, FILE_2, MONTH, read_every_file=True), "ok")
        self.assertEqual(self.opened, 3)
        self.assertEqual({n: rows(n) for n in reused}, reused)

    def test_another_reader_reads_every_file_again(self):
        self.load(FILE_1, FILE_2)
        log = self.tables["sharepoint/file_log"]
        self.tables["sharepoint/file_log"] = log.set_column(
            log.schema.get_field_index("reader_version"), "reader_version", pa.array(["other"] * log.num_rows))
        self.load(FILE_1, FILE_2)
        self.assertEqual((self.opened, self.counted()), (2, 140))

    def test_a_run_that_breaks_off_in_the_writes_makes_the_next_run_read_every_file(self):
        self.load(FILE_1)
        self.fail_write = "sharepoint/sell_out"
        self.assertEqual(self.load(FILE_1, FILE_2), "write broke off")
        self.fail_write = None
        self.assertEqual(self.load(FILE_1, FILE_2), "ok")
        self.assertEqual((self.opened, self.counted()), (2, 140))

    def without_the_new_columns(self):
        """The tables as the version before the column folder wrote them."""
        new = {"folder", "reader_version", "reused", "name_warning"}
        for name, table in list(self.tables.items()):
            if name != "sharepoint/file_version":
                kept = new - ({"folder"} if name.endswith("file_log") else set())
                self.tables[name] = table.drop_columns([c for c in table.column_names if c in kept])

    def test_the_first_run_keeps_the_rows_and_the_issues_of_a_file_name_in_two_folders(self):
        name = "202612 Report.xlsx"
        twice = sales(*((12, d) for d in range(1, 8)), (12, 3))
        proseware = (PROSEWARE, name, 9, BROKEN)
        november, october = (STOCK_NOVEMBER, "Adatum.xlsx", 1, stock(100)), (STOCK_OCTOBER, "Adatum.xlsx", 1, stock(50))
        for content in (twice, BROKEN):
            self.setUp()
            self.load((ADATUM, name, 9, twice), proseware, november, october)
            seen = {i["first_seen"] for i in self.tables["sharepoint/issue"].to_pylist()}
            self.without_the_new_columns()
            self.assertIn("not read", self.load((ADATUM, name, 10, content), proseware, november, (*october[:2], 2, content)))
            self.assertEqual((self.counted(), self.stock_packs()), (80, 300))
            issues = self.tables["sharepoint/issue"].to_pylist()
            self.assertEqual(({i["status"] for i in issues}, {i["first_seen"] for i in issues}), ({"open"}, seen))

    def test_the_first_run_after_tables_without_the_new_columns(self):
        self.load(FILE_1, (STOCK_NOVEMBER, "Adatum.xlsx", 1, stock(100)))
        self.without_the_new_columns()
        self.assertIn("not read", self.load((*FILE_1[:2], 9, BROKEN), (STOCK_NOVEMBER, "Adatum.xlsx", 1, stock(100))))
        self.assertEqual((self.counted(), self.stock_packs()), (70, 200))


if __name__ == "__main__":
    unittest.main()
