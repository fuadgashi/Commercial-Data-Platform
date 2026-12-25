"""dax_names - every table a DAX expression names exists in the model.

    python scripts/dax_names.py           exit 1 on any unknown table

Loading the model does not resolve DAX: a measure that names a removed table loads
without complaint and only fails when Desktop evaluates it. This check reads every
measure, calculated column and function in the TMDL and lists the tables it names -
Table[Column], 'Table'[Column], and a bare table inside a table function such as
REMOVEFILTERS, ALL, VALUES or FILTER - that no table file defines. Power Query
partitions and shared expressions (expressions.tmdl), comments and text literals are
left out; local variables and function parameters are not tables.
"""
import glob
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.path.join(REPO, "reports", "Commercial-Model.SemanticModel", "definition")

TABLE_FUNCTIONS = (
    "REMOVEFILTERS|ALL|ALLEXCEPT|ALLNOBLANKROW|ALLSELECTED|VALUES|DISTINCT|FILTER|COUNTROWS|"
    "ISEMPTY|RELATEDTABLE|CALCULATETABLE|SUMX|AVERAGEX|MAXX|MINX|COUNTX|ADDCOLUMNS|SUMMARIZE|"
    "CROSSFILTER|USERELATIONSHIP|TREATAS|KEEPFILTERS"
)


def model_tables():
    tables = set()
    for f in glob.glob(os.path.join(MODEL, "tables", "*.tmdl")):
        m = re.search(r"^table\s+('?)(.+?)\1\s*$", open(f, encoding="utf-8").read(), re.M)
        if m:
            tables.add(m.group(2))
    return tables


def dax_text(text):
    # Power Query partitions and shared expressions, comments and string literals are not DAX table references
    text = re.sub(r"partition .*?(?=\n\t(?:measure|column|partition|annotation|hierarchy)|\Z)", "", text, flags=re.S)
    text = re.sub(r"^expression .*?(?=^expression |\Z)", "", text, flags=re.S | re.M)
    text = re.sub(r"--[^\n]*|///[^\n]*|//[^\n]*", "", text)
    return re.sub(r'"(?:[^"]|"")*"', '""', text)


def named_tables(text):
    names = set(re.findall(r"'([^']+)'\s*\[", text))
    names |= set(re.findall(r"(?<![\w'\]])([A-Za-z_]\w*)\[", text))
    names |= set(re.findall(r"(?:" + TABLE_FUNCTIONS + r")\s*\(\s*'([^']+)'\s*[,)]", text))
    names |= set(re.findall(r"(?:" + TABLE_FUNCTIONS + r")\s*\(\s*([A-Za-z_]\w*)\s*[,)]", text))
    return names


def main():
    tables = model_tables()
    files = glob.glob(os.path.join(MODEL, "**", "*.tmdl"), recursive=True)
    declared = set()
    for f in files:
        t = open(f, encoding="utf-8").read()
        declared |= set(re.findall(r"\bVAR\s+(\w+)", t))
        declared |= set(re.findall(r"[(,]\s*(\w+)\s*:", t))   # function parameters
    unknown = set()
    for f in files:
        for name in named_tables(dax_text(open(f, encoding="utf-8").read())):
            if name not in tables and name not in declared and not name.startswith("_"):
                unknown.add((os.path.relpath(f, MODEL), name))
    for path, name in sorted(unknown):
        print(f"UNKNOWN TABLE  {name}  in {path}")
    print(f"tables {len(tables)}, unknown {len(unknown)}")
    return 1 if unknown else 0


if __name__ == "__main__":
    sys.exit(main())
