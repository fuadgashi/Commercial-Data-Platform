"""Block every Azure command except three kinds, and every command that names api.fabric.microsoft.com
or api.powerbi.com, before Claude Code runs a Bash, PowerShell or terminal-tab command (docs/working-method.md):
a second layer next to the deny rules in .claude/settings.json.

Reads the command with scripts/guard_common.py, so quotes, escapes, prefixes and shell code meet the guard.
The allowed Azure commands:
1. `az account show`.
2. `az rest --method get` against https://api.fabric.microsoft.com, written as
   `az rest --method get --url https://api.fabric.microsoft.com/<path>` with the optional flags
   --resource https://api.fabric.microsoft.com, --query and --output; a read of roleAssignments needs --query.
3. `az rest` against https://api.powerbi.com/v1.0/myorg/ with --resource https://analysis.windows.net/powerbi/api
   and the optional flags --body, --query and --output: the method get without --body on a path without the
   segment users and outside admin/, with no users in the query string, and the method post on
   groups/<id>/datasets/<id>/ followed by refreshes or executeQueries.
Every allowed az rest is a plain command that starts with az, az.cmd or az.exe, with no prefix, no wrapper
and no & before the command, so the ask rule of .claude/settings.json meets the call; the call uses https and
the named host without user, password or port, repeats no flag, and runs in a command without $, backtick, < or >.
A command other than az that names api.fabric.microsoft.com or api.powerbi.com blocks, except a read-only
tool: grep, rg, egrep, fgrep, findstr, Select-String, sls, cat, type, head, tail, less, more, wc,
and git log, show, diff, grep, blame and status.
A python command that runs a file blocks when the file names fabric.microsoft.com, powerbi.com or
analysis.windows.net: docs/working-method.md runs such a script only in Fabric or in GitHub Actions.
Asks before code that the reader cannot read, such as python -c or a program from a variable.
Exit 2 with the reason on stderr blocks the command; the decision "ask" on stdout asks the repo owner.
"""

import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

import guard_common

FABRIC_HOST = "api.fabric.microsoft.com"
FABRIC_RESOURCE = "https://" + FABRIC_HOST
POWERBI_HOST = "api.powerbi.com"
POWERBI_RESOURCE = "https://analysis.windows.net/powerbi/api"
POWERBI_PREFIX = "/v1.0/myorg/"
POWERBI_POST = re.compile(
    r"^/v1\.0/myorg/groups/[0-9a-f-]+/datasets/[0-9a-f-]+/(refreshes|executeQueries)$",
    re.IGNORECASE,
)
FLAGS = {
    "--method": "method", "-m": "method",
    "--url": "url", "--uri": "url", "-u": "url",
    "--resource": "resource",
    "--body": "body", "-b": "body",
    "--output": "output", "-o": "output",
    "--query": "query",
}
OUTPUTS = {"json", "jsonc", "tsv", "table", "yaml", "yamlc", "none"}
AZ_WORDS = {"az", "az.cmd", "az.exe"}
READ_ONLY_TOOLS = {"grep", "rg", "egrep", "fgrep", "findstr", "select-string", "sls", "cat", "type",
                   "head", "tail", "less", "more", "wc"}
READ_ONLY_GIT = {"log", "show", "diff", "grep", "blame", "status"}
SCRIPT_HOSTS = ("fabric.microsoft.com", "powerbi.com", "analysis.windows.net")
PYTHONS = {"python", "python3", "pythonw", "py"}
ROOT = Path(__file__).resolve().parent.parent


def _https_url(value, host):
    """Report whether value is an https URL on host, with no user, password, port, backslash or space."""
    if "\\" in value or any(character.isspace() for character in value):
        return False
    try:
        url = urlparse(value)
        return (url.scheme == "https" and url.hostname == host
                and url.username is None and url.password is None and url.port is None)
    except ValueError:
        return False


def rest_flags(args):
    """Return the flags of `az rest` as a dict, or None when a flag is unknown, repeated or without a value."""
    seen = {}
    index = 0
    while index < len(args):
        flag = args[index]
        if flag.startswith("--") and "=" in flag:
            flag, value = flag.split("=", 1)
            index += 1
        elif index + 1 < len(args):
            value = args[index + 1]
            index += 2
        else:
            return None
        name = FLAGS.get(flag.lower())
        if name is None or name in seen:
            return None
        seen[name] = value
    if seen.get("output", "json").lower() not in OUTPUTS:
        return None
    return seen


def fabric_read_reason(seen):
    """Return None when the flags form the Fabric read that docs/working-method.md allows, else the reason."""
    if "body" in seen or seen.get("method", "").lower() != "get":
        return "the Fabric call is no get without --body"
    if not _https_url(seen.get("url", ""), FABRIC_HOST):
        return "the URL is no https URL of api.fabric.microsoft.com"
    if seen.get("resource", FABRIC_RESOURCE).rstrip("/").lower() != FABRIC_RESOURCE:
        return "the resource is not https://api.fabric.microsoft.com"
    if "roleassignments" in urlparse(seen["url"]).path.lower() and "query" not in seen:
        return "a read of role assignments needs --query, so the output holds no user principal name"
    return None


def powerbi_reason(seen):
    """Return None when the flags form a Power BI call that docs/working-method.md allows, else the reason."""
    if not _https_url(seen.get("url", ""), POWERBI_HOST):
        return "the URL is no https URL of api.powerbi.com"
    if seen.get("resource", "").rstrip("/").lower() != POWERBI_RESOURCE:
        return "the resource is not https://analysis.windows.net/powerbi/api"
    url = urlparse(seen["url"])
    path = unquote(url.path).lower()
    method = seen.get("method", "").lower()
    if method == "get":
        if "body" in seen:
            return "a get carries --body"
        if not path.startswith(POWERBI_PREFIX):
            return "the path is outside /v1.0/myorg/"
        if "/admin/" in path or path.endswith("/admin"):
            return "the path is an admin path"
        if "users" in path.split("/"):
            return "the path holds the segment users"
        query = unquote(url.query).lower()
        if "users" in query:
            return "the query string names users"
        return None
    if method == "post" and POWERBI_POST.match(url.path):
        return None
    return "the method and the path are no Power BI call that docs/working-method.md names"


def rest_reason(args, text):
    """Return None when `az rest` with these arguments is allowed, else the reason."""
    if guard_common.has_expansion(text) or guard_common.has_redirection(text):
        return "an az rest call runs in a command with $, a backtick, < or >"
    seen = rest_flags(args)
    if seen is None:
        return "az rest holds an unknown flag, a repeated flag or a flag without a value"
    url = seen.get("url", "")
    if _https_url(url, FABRIC_HOST):
        return fabric_read_reason(seen)
    if _https_url(url, POWERBI_HOST):
        return powerbi_reason(seen)
    return "the URL is no https URL of api.fabric.microsoft.com or api.powerbi.com"


def _single_rest(text):
    """The arguments after `az rest` when the text is exactly one az rest command, else None."""
    try:
        commands = guard_common.simple_commands(text)
    except guard_common.ParseError:
        return None
    names = {(c.name, c.args) for c in commands}
    if len(names) != 1:
        return None
    name, args = names.pop()
    if name != "az" or not args or args[0].lower() != "rest":
        return None
    return list(args[1:])


def is_fabric_read(text):
    """Report whether the text is exactly an `az rest --method get` against api.fabric.microsoft.com."""
    args = _single_rest(text)
    if args is None or guard_common.has_expansion(text) or guard_common.has_redirection(text):
        return False
    seen = rest_flags(args)
    return seen is not None and _https_url(seen.get("url", ""), FABRIC_HOST) and fabric_read_reason(seen) is None


def is_powerbi_call(text):
    """Report whether the text is exactly an `az rest` against api.powerbi.com that docs/working-method.md names."""
    args = _single_rest(text)
    if args is None or guard_common.has_expansion(text) or guard_common.has_redirection(text):
        return False
    seen = rest_flags(args)
    return seen is not None and powerbi_reason(seen) is None


def _read_only(command):
    if command.name in READ_ONLY_TOOLS:
        return True
    return command.name == "git" and bool(command.args) and command.args[0].lower() in READ_ONLY_GIT


def _python_script(args):
    """The file that a python command runs, or None for -c, -m or no file."""
    skip = False
    for arg in args:
        if skip:
            skip = False
        elif arg in ("-c", "-m"):
            return None
        elif arg in ("-W", "-X", "--check-hash-based-pycs"):
            skip = True
        elif not arg.startswith("-"):
            return arg
    return None


def script_reason(command, cwd):
    """Return ("block", reason) when a python command runs a file that names a host that docs/working-method.md allows, else None."""
    script = _python_script(command.args) if command.name in PYTHONS else None
    if script is None:
        return None
    path = Path(script) if Path(script).is_absolute() else Path(cwd or ROOT) / script
    try:
        text = path.read_text(encoding="utf-8", errors="replace").lower()
    except FileNotFoundError:
        return None
    except OSError as error:
        return "ask", f"{script} could not be read: {type(error).__name__}"
    for host in SCRIPT_HOSTS:
        if host in text:
            return "block", f"{script} names {host}; docs/working-method.md runs such a script only in Fabric or in GitHub Actions"
    return None


def decide(command, cwd=None):
    """Return None to allow, ("block", reason) or ("ask", reason)."""
    commands = guard_common.simple_commands(command)
    for c in commands:
        result = script_reason(c, cwd)
        if result:
            return result
        if c.name == "az":
            args = list(c.args)
            lowered = [arg.lower() for arg in args]
            if lowered[:2] == ["account", "show"]:
                continue
            if lowered[:1] == ["rest"]:
                if not (c.plain and c.word.lower() in AZ_WORDS):
                    return "block", ("an az rest call runs only as a plain command that starts with az, "
                                     "so the ask rule of .claude/settings.json meets the call")
                reason = rest_reason(args[1:], command)
                if reason:
                    return "block", reason
                continue
            return "block", ("the command runs an Azure command other than az account show and the az rest calls "
                             f"that docs/working-method.md names: az {' '.join(args)}".rstrip())
        if _read_only(c):
            continue
        joined = " ".join(c.args).lower()
        for host in (FABRIC_HOST, POWERBI_HOST):
            if host in joined:
                return "block", f"{c.name} names {host}"
    opaque = guard_common.opaque_reason(commands)
    if opaque:
        return "ask", opaque
    return None


def check(command):
    """Return the reason to block the command, or None."""
    result = decide(command)
    return result[1] if result and result[0] == "block" else None


def main(stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr):
    return guard_common.run_hook("az_guard.py", lambda command, data: decide(command, data.get("cwd")), stdin, stdout, stderr)


if __name__ == "__main__":
    sys.exit(main())
