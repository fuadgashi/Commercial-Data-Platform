"""Check README.md, CLAUDE.md and docs/ against each other and against the code.

Links: a link to a file needs the file, and an anchor needs a heading. Citations: [[name]] needs an entry in
docs/sources.md, and every entry needs a citation. Names: a word in backticks that looks like a table, measure, function
or file must occur in the repository. Pointers: a comment in the code that names docs/x.md, or docs/x.md with a section
after a comma, must lead to a file and a heading that exist.

Run from anywhere: python scripts/docs_check.py. Exits 1 on any finding.
"""
import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
DOCS = [ROOT / "README.md", ROOT / "CLAUDE.md", *sorted((ROOT / "docs").glob("*.md"))]
CODE = (".tmdl", ".py", ".ts", ".tsx", ".mjs", ".css", ".dax", ".yml")
SKIP = {".git", "node_modules", "dist", "__pycache__"}
LINK = re.compile(r"\]\(([^)\s]+)\)")
CITE = re.compile(r"\[\[([\w-]+)\]\]\(sources\.md#([\w-]+)\)")
POINTER = re.compile(r"docs/([\w-]+)\.md(?:, ([A-Z][A-Za-z ]+))?")
NAME = re.compile(r"^(?:[A-Z][a-z]+[A-Z]\w*|[A-Za-z]+(?:_\w+)+|[A-Z][\w-]*(?: [\w/-]+)+|[\w./-]+\.(?:py|ts|tsx|json|yml|tmdl|md))$")


def headings(path):
    text = re.sub(r"^```.*?^```", "", path.read_text(encoding="utf-8"), flags=re.S | re.M)
    return [line.lstrip("#").strip() for line in text.splitlines() if re.match(r"#{1,6} ", line)]


def anchors(path):
    return {re.sub(r"[^\w\- ]", "", title.lower()).replace(" ", "-") for title in headings(path)}


def files():
    for path in ROOT.rglob("*"):
        if path.is_file() and not SKIP & set(path.relative_to(ROOT).parts):
            yield path


def main():
    findings, cited, pointers = [], set(), 0
    code = {p: p.read_text(encoding="utf-8", errors="ignore") for p in files()
            if p.suffix in (*CODE, ".json") and p.name not in ("package-lock.json", "docs_check.py")}
    corpus = "\n".join(code.values()) + "\n".join(p.relative_to(ROOT).as_posix() for p in files())
    sources = ROOT / "docs" / "sources.md"
    entries = {line[4:].strip() for line in sources.read_text(encoding="utf-8").splitlines() if line.startswith("### ")}
    for doc in DOCS:
        fence = False
        for number, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
            where = f"{doc.relative_to(ROOT).as_posix()}:{number}"
            if line.startswith("```"):
                fence = not fence
            if fence:
                continue
            for target in LINK.findall(line):
                if re.match(r"[a-z]+:", target):
                    continue
                name, _, anchor = target.partition("#")
                path = (doc.parent / unquote(name)).resolve() if name else doc
                if not path.exists():
                    findings.append(f"{where}  missing file  {target}")
                elif anchor and anchor not in anchors(path):
                    findings.append(f"{where}  missing heading  {target}")
            for name, anchor in CITE.findall(line):
                cited.add(name)
                if name != anchor or name not in entries:
                    findings.append(f"{where}  citation without an entry  {name}")
            for token in re.findall(r"`([^`]+)`", line):
                if NAME.match(token) and token not in corpus:
                    findings.append(f"{where}  not in the repository  {token}")
    findings += [f"docs/sources.md  nobody cites  {name}" for name in sorted(entries - cited)]
    titles = {doc.stem: headings(doc) for doc in DOCS}
    for path, text in code.items():
        for number, line in enumerate(text.splitlines(), 1):
            for name, section in POINTER.findall(line):
                pointers += 1
                where = f"{path.relative_to(ROOT).as_posix()}:{number}"
                if name not in titles:
                    findings.append(f"{where}  missing document  docs/{name}.md")
                elif section and not any(section.strip().startswith(title) for title in titles[name]):
                    findings.append(f"{where}  missing section  docs/{name}.md, {section}")
    print("\n".join([*findings, f"{len(DOCS)} documents, {pointers} pointers, {len(findings)} finding(s)"]))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
