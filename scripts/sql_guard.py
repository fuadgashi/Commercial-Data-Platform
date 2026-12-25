"""Block every sqlcmd command outside the read-only form that docs/working-method.md names, before Claude Code runs
a Bash, PowerShell or terminal-tab command: a second layer next to the ask rule in .claude/settings.json.

The allowed commands:
1. `sqlcmd --version`.
2. `sqlcmd -S <endpoint> -d <lakehouse> --authentication-method ActiveDirectoryDefault -Q "<query>"`,
   with only the optional flags -W, -s <one character> and -h <number>, where
   - <endpoint> is a SQL analytics endpoint that docs/platform.md names,
   - <lakehouse> is bronze, silver or gold,
   - <query> starts with SELECT or WITH, and holds no ;, no word of WRITE_WORDS and no sqlcmd command,
   and the environment variable AZURE_TOKEN_CREDENTIALS holds AzureCliCredential.
Every allowed command runs in a command without $ and backtick, and repeats no flag.

Reads the command with scripts/guard_common.py, so quotes, escapes, prefixes and shell code meet the guard.
A simple command is a sqlcmd command when the program name is sqlcmd.
Asks before code that the reader cannot read, such as python -c or a program from a variable.
Exit 2 with the reason on stderr blocks the command; the decision "ask" on stdout asks the repo owner.
"""

import os
import re
import sys
from pathlib import Path

import guard_common

SQLCMD_WORDS = {"sqlcmd", "sqlcmd.exe"}
RULES_FILE = Path(__file__).resolve().parent.parent / "docs" / "platform.md"
ENDPOINT = re.compile(r"\b[a-z0-9-]+\.datawarehouse\.fabric\.microsoft\.com\b")
LAKEHOUSES = {"bronze", "silver", "gold"}
AUTHENTICATION = "activedirectorydefault"
TOKEN_CREDENTIALS = "azureclicredential"
QUERY_START = re.compile(r"\s*(select|with)\b", re.IGNORECASE)
WRITE_WORDS = re.compile(
    r"\b(into|insert|update|delete|merge|create|alter|drop|truncate|grant|deny|revoke|exec|execute)\b",
    re.IGNORECASE,
)
SQLCMD_COMMAND = re.compile(r"!!|(^|\s):\w")
HEADERS = re.compile(r"^-?\d+$")
VALUE_FLAGS = {
    "-S": "server",
    "-d": "database",
    "--authentication-method": "authentication",
    "-Q": "query",
    "-s": "separator",
    "-h": "headers",
}
SWITCHES = {"-W": "trim", "--version": "version"}
REQUIRED = ("server", "database", "authentication", "query")


def endpoints(rules_file=RULES_FILE):
    """Return every SQL analytics endpoint that the rules file names, in lowercase; none when the file is missing."""
    path = Path(rules_file)
    if not path.is_file():
        return set()
    return set(ENDPOINT.findall(path.read_text(encoding="utf-8").lower()))


def _flags(rest):
    """Return the flags of a sqlcmd command as a dict, or None when a flag is unknown, repeated or without a value."""
    seen = {}
    index = 0
    while index < len(rest):
        flag = rest[index]
        if flag in SWITCHES:
            name, value = SWITCHES[flag], True
            index += 1
        else:
            if flag.startswith("--") and "=" in flag:
                flag, value = flag.split("=", 1)
                index += 1
            elif index + 1 < len(rest):
                value = rest[index + 1]
                index += 2
            else:
                return None
            name = VALUE_FLAGS.get(flag)
            if name is None:
                return None
        if name in seen:
            return None
        seen[name] = value
    return seen


def query_reason(query):
    """Return the reason to block the query, or None when the query is one read-only statement."""
    if not QUERY_START.match(query):
        return "the query does not start with SELECT or WITH"
    if ";" in query:
        return "the query holds a ;"
    word = WRITE_WORDS.search(query)
    if word:
        return f"the query holds the word {word.group(1).upper()}"
    if SQLCMD_COMMAND.search(query):
        return "the query holds a sqlcmd command"
    return None


def run_reason(args, rules_file, environ):
    """Return the reason to block one sqlcmd command, or None to allow the command."""
    seen = _flags(list(args))
    if seen is None:
        return "the command is no plain sqlcmd with the flags that docs/working-method.md names"
    if seen == {"version": True}:
        return None
    if "version" in seen:
        return "the command joins --version with other flags"
    missing = [name for name in REQUIRED if name not in seen]
    if missing:
        return "the command lacks " + ", ".join(missing)
    if seen["server"].lower() not in endpoints(rules_file):
        return "the server is no SQL analytics endpoint that docs/platform.md names"
    if seen["database"].lower() not in LAKEHOUSES:
        return "the database is not bronze, silver or gold"
    if seen["authentication"].lower() != AUTHENTICATION:
        return "the authentication method is not ActiveDirectoryDefault"
    if "headers" in seen and not HEADERS.match(seen["headers"]):
        return "the value of -h is no number"
    if "separator" in seen and len(seen["separator"]) != 1:
        return "the value of -s is not one character"
    reason = query_reason(seen["query"])
    if reason:
        return reason
    if environ.get("AZURE_TOKEN_CREDENTIALS", "").lower() != TOKEN_CREDENTIALS:
        return "AZURE_TOKEN_CREDENTIALS does not hold AzureCliCredential"
    return None


def decide(command, rules_file=RULES_FILE, environ=None):
    """Return None to allow, ("block", reason) or ("ask", reason)."""
    environ = os.environ if environ is None else environ
    commands = guard_common.simple_commands(command)
    for c in commands:
        if c.name != "sqlcmd":
            continue
        if not (c.plain and c.word.lower() in SQLCMD_WORDS):
            return "block", ("sqlcmd runs only as a plain command that starts with sqlcmd, "
                             "so the ask rule of .claude/settings.json meets the command")
        if guard_common.has_expansion(command):
            return "block", "a sqlcmd command runs in a command with $ or a backtick"
        reason = run_reason(c.args, rules_file, environ)
        if reason:
            return "block", f"{reason}: sqlcmd {' '.join(c.args)}".rstrip()
    opaque = guard_common.opaque_reason(commands)
    if opaque:
        return "ask", opaque
    return None


def check(command, rules_file=RULES_FILE, environ=None):
    """Return the reason to block the command, or None."""
    result = decide(command, rules_file, environ)
    return result[1] if result and result[0] == "block" else None


def main(stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr):
    return guard_common.run_hook("sql_guard.py", lambda command, data: decide(command), stdin, stdout, stderr)


if __name__ == "__main__":
    sys.exit(main())
