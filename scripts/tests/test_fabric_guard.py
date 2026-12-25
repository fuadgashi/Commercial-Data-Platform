"""Unit tests for scripts/fabric_guard.py and the Fabric MCP rules of .claude/settings.json. No network, no Fabric."""

import io
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import fabric_guard  # noqa: E402

PREFIX = fabric_guard.PREFIX
WRITING_WORDS = ["create", "update", "delete", "add", "assign", "move", "run", "cancel",
                 "modify", "reset", "upload", "execute", "download"]


def run(payload):
    """Run the hook with the payload as stdin; return the exit code and the printed text."""
    stdout = io.StringIO()
    code = fabric_guard.main(io.StringIO(payload), stdout)
    return code, stdout.getvalue()


def decision(output):
    return json.loads(output)["hookSpecificOutput"]["permissionDecision"]


class Hook(unittest.TestCase):
    def test_allowed_read_tool_prints_nothing(self):
        code, output = run(json.dumps({"tool_name": PREFIX + "core_list-workspaces"}))
        self.assertEqual((code, output), (0, ""))

    def test_listed_write_tool_asks(self):
        code, output = run(json.dumps({"tool_name": PREFIX + "core_delete-item"}))
        self.assertEqual((code, decision(output)), (0, "ask"))

    def test_unknown_tool_asks(self):
        code, output = run(json.dumps({"tool_name": PREFIX + "core_a-tool-of-a-later-version"}))
        self.assertEqual((code, decision(output)), (0, "ask"))
        self.assertEqual(json.loads(output)["hookSpecificOutput"]["hookEventName"], "PreToolUse")

    def test_broken_input_asks(self):
        for payload in ["", "not json", "[]", "{}", json.dumps({"tool_name": None})]:
            code, output = run(payload)
            self.assertEqual((code, decision(output)), (0, "ask"), payload)

    def test_unreadable_settings_file_asks(self):
        with mock.patch.object(fabric_guard, "SETTINGS", Path("no-such-folder/settings.json")):
            code, output = run(json.dumps({"tool_name": PREFIX + "core_list-workspaces"}))
        self.assertEqual((code, decision(output)), (0, "ask"))


class Settings(unittest.TestCase):
    def setUp(self):
        permissions = json.loads(fabric_guard.SETTINGS.read_text(encoding="utf-8"))["permissions"]
        self.lists = {name: [rule for rule in permissions[name] if rule.startswith(PREFIX)]
                      for name in ["allow", "ask", "deny"]}

    def test_no_allowed_tool_holds_a_writing_word(self):
        for rule in self.lists["allow"]:
            words = rule[len(PREFIX):].replace("_", "-").split("-")
            for word in WRITING_WORDS:
                self.assertNotIn(word, words, rule)

    def test_no_tool_sits_in_two_lists(self):
        rules = self.lists["allow"] + self.lists["ask"] + self.lists["deny"]
        self.assertEqual(len(rules), len(set(rules)))


if __name__ == "__main__":
    unittest.main()
