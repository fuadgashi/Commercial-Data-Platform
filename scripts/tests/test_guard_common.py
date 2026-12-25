"""Unit tests for scripts/guard_common.py: how the guards read a command. No network, no repo."""

import io
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import guard_common  # noqa: E402

PUSH = "pu" + "sh"


def found(text):
    """The (name, args) of every simple command of both readings."""
    return {(command.name, " ".join(command.args)) for command in guard_common.simple_commands(text)}


class Readings(unittest.TestCase):
    def test_quotes_and_escapes_meet_the_program_name(self):
        for text in ['"a"z login', "a\\z login", "a`z login", "'az' login", 'a"z" login']:
            self.assertIn(("az", "login"), found(text), text)

    def test_folder_and_suffix_leave_the_program_name(self):
        for text in ["/usr/bin/az login", '& "C:\\Program Files\\az.cmd" login', "az.exe login"]:
            self.assertIn(("az", "login"), found(text), text)

    def test_every_separator_starts_a_new_command(self):
        for text in [f"ls; git {PUSH}", f"ls && git {PUSH}", f"ls || git {PUSH}", f"ls | git {PUSH}",
                     f"ls & git {PUSH}", f"ls\ngit {PUSH}", f"(git {PUSH})"]:
            self.assertIn(("git", PUSH), found(text), text)

    def test_command_substitution_is_a_command(self):
        for text in ["echo $(az login)", "echo `az login`", "$(az login)"]:
            self.assertIn(("az", "login"), found(text), text)

    def test_prefixes_leave_the_program(self):
        for text in [f"FOO=1 git {PUSH}", f"env -i FOO=1 git {PUSH}", f"sudo -u someone git {PUSH}",
                     f"timeout 10 git {PUSH}", f"nice -n 5 git {PUSH}", f"xargs -n1 git {PUSH}",
                     f"command git {PUSH}", f"exec git {PUSH}", f"nohup git {PUSH}"]:
            self.assertIn(("git", PUSH), found(text), text)

    def test_shell_code_is_read_again(self):
        for text in [f"bash -c 'git {PUSH} origin main'", f'sh -c "git {PUSH} origin main"',
                     f'pwsh -Command "git {PUSH} origin main"', f"powershell -c 'git {PUSH} origin main'",
                     f"cmd /c git {PUSH} origin main"]:
            self.assertIn(("git", f"{PUSH} origin main"), found(text), text)

    def test_redirections_hold_no_command(self):
        self.assertEqual(found("git log > out.txt 2>&1"), {("git", "log 2")})

    def test_a_lookup_holds_no_command(self):
        self.assertEqual(found("command -v az"), set())

    def test_quoted_text_stays_one_argument(self):
        self.assertEqual(found(f'git commit -m "do not git {PUSH} origin main"'),
                         {("git", f"commit -m do not git {PUSH} origin main")})

    def test_a_quoted_operator_stays_an_argument(self):
        for separator in ('"|"', "'|'", '";"', "'&'"):
            with self.subTest(separator=separator):
                self.assertIn(("sqlcmd", f"-s {separator[1]}"), found(f"sqlcmd -s {separator}"))

    def test_an_escaped_operator_stays_an_argument(self):
        self.assertIn(("sqlcmd", "-s |"), found("sqlcmd -s \\|"))
        self.assertIn(("sqlcmd", "-s |"), found("sqlcmd -s `|"))

    def test_an_operator_outside_quotes_still_splits(self):
        self.assertEqual(found('sqlcmd -s "|" | findstr x'), {("sqlcmd", "-s |"), ("findstr", "x")})

    def test_a_substitution_inside_double_quotes_is_a_command(self):
        for text in (f'echo "$(git {PUSH} origin main)"', f'echo "`git {PUSH} origin main`"',
                     f'Write-Output "$(git {PUSH} origin main)"'):
            with self.subTest(text=text):
                self.assertIn(("git", f"{PUSH} origin main"), found(text))

    def test_a_substitution_inside_single_quotes_stays_text(self):
        self.assertNotIn(("git", f"{PUSH} origin main"), found(f"grep '$(git {PUSH} origin main)' notes.txt"))

    def test_an_unclosed_quote_raises_parse_error(self):
        with self.assertRaises(guard_common.ParseError):
            guard_common.simple_commands("echo 'unclosed")


class Opaque(unittest.TestCase):
    def reason(self, text):
        return guard_common.opaque_reason(guard_common.simple_commands(text))

    def test_code_the_guards_cannot_read(self):
        for text in ['python -c "print(1)"', "python3 -c 'x'", "node -e 'x'", "perl -e 'x'", "ruby -e 'x'",
                     "eval \"$X\"", "iex $X", "Invoke-Expression $X", "powershell -EncodedCommand ZQBj",
                     "pwsh -enc ZQBj", f"$GIT {PUSH}"]:
            self.assertIsNotNone(self.reason(text), text)

    def test_a_shell_that_reads_a_pipe_or_a_file_is_opaque(self):
        for text in ("echo x | bash", "sh < script.sh", "bash script.sh", "Get-Content x.ps1 | pwsh", "cmd < x.bat"):
            with self.subTest(text=text):
                self.assertIsNotNone(guard_common.opaque_reason(guard_common.simple_commands(text)))

    def test_code_the_guards_read(self):
        for text in ["git status", "python scripts/check.py", "bash -c 'git status'", 'pwsh -Command "git status"',
                     "python -m unittest discover -b -s scripts/tests"]:
            self.assertIsNone(self.reason(text), text)


class Ask(unittest.TestCase):
    def test_ask_prints_the_decision(self):
        out = io.StringIO()
        guard_common.ask("a reason", out)
        decision = json.loads(out.getvalue())["hookSpecificOutput"]
        self.assertEqual(decision["permissionDecision"], "ask")
        self.assertEqual(decision["permissionDecisionReason"], "a reason")


if __name__ == "__main__":
    unittest.main()
