"""Ask before every Fabric MCP tool that .claude/settings.json does not allow (docs/working-method.md, The guards).

Reads the PreToolUse hook input as JSON from stdin.
A tool in the allow rules of .claude/settings.json passes without output: the permission rules decide.
Every other Fabric MCP tool, and every error, prints the decision "ask" as JSON on stdout.
Always exits 0; .claude/settings.json blocks the tool when the script fails to start.
"""

import json
import sys
from pathlib import Path

SETTINGS = Path(__file__).resolve().parent.parent / ".claude" / "settings.json"
PREFIX = "mcp__fabric__"


def allowed_tools(settings_text):
    """The Fabric MCP tools in the allow rules of the settings file."""
    rules = json.loads(settings_text)["permissions"]["allow"]
    return {rule for rule in rules if rule.startswith(PREFIX)}


def check(tool_name, allowed):
    """Return the reason to ask, or None to leave the decision to the permission rules."""
    if tool_name in allowed:
        return None
    return f"{tool_name} is outside the read-only Fabric MCP tools that .claude/settings.json allows"


def main(stdin=sys.stdin, stdout=sys.stdout):
    try:
        tool_name = json.load(stdin)["tool_name"]
        reason = check(tool_name, allowed_tools(SETTINGS.read_text(encoding="utf-8")))
    except Exception as error:
        reason = f"scripts/fabric_guard.py failed: {type(error).__name__}"
    if reason:
        json.dump({"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "ask",
            "permissionDecisionReason": reason,
        }}, stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
