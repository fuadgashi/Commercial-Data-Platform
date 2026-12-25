"""Check the Fabric items under fabric/: every notebook compiles, the pipeline runs only items that exist and in an order
without a loop, and every variable a notebook reads is in the Variable library.

Run from anywhere: python scripts/fabric_check.py. Exits 1 on any finding. Needs no package and no connection.
"""
import ast
import json
import pathlib
import re
import sys

FABRIC = pathlib.Path(__file__).resolve().parent.parent / "fabric"
findings = []


def display_name(item):
    return json.loads((item / ".platform").read_text(encoding="utf-8"))["metadata"]["displayName"]


items = sorted(p for p in FABRIC.iterdir() if p.is_dir())
names = {display_name(p) for p in items}
for item in items:
    if item.name.rsplit(".", 1)[0] != display_name(item):
        findings.append(f"{item.name}  the folder and the display name differ")

variables = {v["name"] for v in json.loads((FABRIC / "variables.VariableLibrary/variables.json").read_text(encoding="utf-8"))["variables"]}
for path in sorted(FABRIC.glob("*.Notebook/notebook-content.py")):
    source = path.read_text(encoding="utf-8")
    try:
        ast.parse(source)
    except SyntaxError as error:
        findings.append(f"{path.parent.name}:{error.lineno}  does not compile: {error.msg}")
    for name in re.findall(r"\bVARS\.(\w+_id)\b", source):
        if name not in variables:
            findings.append(f"{path.parent.name}  reads the variable {name}, which the Variable library lacks")

for path in sorted(FABRIC.glob("*.DataPipeline/pipeline-content.json")):
    activities = json.loads(path.read_text(encoding="utf-8"))["properties"]["activities"]
    after = {a["name"]: {d["activity"] for d in a.get("dependsOn", [])} for a in activities}
    for activity in activities:
        for name in after[activity["name"]] - set(after):
            findings.append(f"{path.parent.name}  {activity['name']} waits for {name}, which is no activity")
        if activity["type"] in ("InvokeCopyJob", "TridentNotebook") and activity["name"] not in names:
            findings.append(f"{path.parent.name}  {activity['name']} runs no item of the folder")
    done = set()
    while ready := {n for n, before in after.items() if n not in done and before <= done}:
        done |= ready
    for name in sorted(set(after) - done):
        findings.append(f"{path.parent.name}  {name} never starts: its order has a loop")

for finding in findings:
    print(finding)
print(f"{len(items)} items, {len(findings)} finding(s)")
sys.exit(1 if findings else 0)
