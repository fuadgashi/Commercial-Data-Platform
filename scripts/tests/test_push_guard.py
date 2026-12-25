"""Unit tests for scripts/push_guard.py: blocked and allowed commands. No network, no repo."""

import io
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import push_guard  # noqa: E402


def reason(command, branch="feature-x"):
    return push_guard.check(command, lambda: branch)


class Blocked(unittest.TestCase):
    def assert_blocked(self, command, branch="feature-x"):
        self.assertIsNotNone(reason(command, branch), command)

    def test_push_that_names_main(self):
        for command in [
            "git push origin main",
            "git push origin HEAD:main",
            "git push origin +main",
            "git push origin :main",
            "git push origin HEAD:refs/heads/main",
            "git push origin feature-x:main",
            "git push --delete origin main",
            'git push origin "main"',
            "git push origin 'main'",
            "GIT PUSH ORIGIN MAIN",
        ]:
            self.assert_blocked(command)

    def test_global_options_and_prefixes(self):
        for command in [
            "git -C ../other push origin main",
            "git -c push.default=current push origin main",
            "GIT_DIR=.git git push origin main",
            "env git push origin main",
            "& git push origin main",
            '& "C:\\Program Files\\Git\\cmd\\git.exe" push origin main',
            "/usr/bin/git push origin main",
            "git.exe push origin main",
        ]:
            self.assert_blocked(command)

    def test_chains_and_wrappers(self):
        for command in [
            "git status && git push origin main",
            "git status; git push origin main",
            "git status || git push origin main",
            "echo x | git push origin main",
            "git status\ngit push origin main",
            'bash -c "git push origin main"',
            "pwsh -Command 'git push origin main'",
        ]:
            self.assert_blocked(command)

    def test_push_with_risky_flags(self):
        for command in [
            "git push --all origin",
            "git push --mirror origin",
            "git push --force origin feature-x",
            "git push --force-with-lease origin feature-x",
            "git push -f origin feature-x",
            "git push --prune origin feature-x",
        ]:
            self.assert_blocked(command)

    def test_escaped_or_quoted_main(self):
        for command in [
            "git push origin HEAD:ma\\in",
            'git push origin "HEAD:ma"in',
            "git push origin HEAD:'main'",
            "g\\it push origin main",
            '"git" push origin main',
            "git p\\ush origin main",
        ]:
            self.assert_blocked(command)

    def test_force_in_a_group_of_short_flags_or_a_refspec(self):
        for command in [
            "git push -fu origin feature-x",
            "git push -uf origin feature-x",
            "git push origin +feature-x",
            "git push origin +HEAD:feature-x",
            "git push --force-if-includes origin feature-x",
            "git push --force-with-lease=feature-x origin feature-x",
        ]:
            self.assert_blocked(command)

    def test_alias_defined_on_the_command_line(self):
        self.assert_blocked("git -c alias.p=push p origin main")
        self.assert_blocked("git -c alias.x=status x")

    def test_alias_that_expands_to_a_push(self):
        aliases = {"p": "push", "pf": "push --force"}
        self.assertIsNotNone(push_guard.check("git p origin main", lambda: "feature-x", aliases.get))
        self.assertIsNotNone(push_guard.check("git pf origin feature-x", lambda: "feature-x", aliases.get))
        self.assertIsNone(push_guard.check("git p origin feature-x", lambda: "feature-x", aliases.get))

    def test_push_inside_cmd(self):
        self.assert_blocked("cmd /c git push origin main")

    def test_push_while_main_is_checked_out(self):
        for command in ["git push", "git push origin", "git push origin HEAD", "git push -u origin feature-x"]:
            self.assert_blocked(command, branch="main")


class Allowed(unittest.TestCase):
    def assert_allowed(self, command, branch="feature-x"):
        self.assertIsNone(reason(command, branch), command)

    def test_push_of_a_feature_branch(self):
        for command in [
            "git push -u origin feature-x",
            "git push origin feature-x",
            "git push",
            "git push origin HEAD",
            "git push -u origin push-guard-hook",
            "git push origin maintenance",
            "git push -u origin main-fix",
        ]:
            self.assert_allowed(command)

    def test_commands_without_a_push_on_main(self):
        for command in [
            "git pull --ff-only origin main",
            "git switch main",
            "git switch -c push-guard-hook",
            "git branch --delete push-guard-hook",
            "git fetch --prune origin",
            "git log main",
            "terraform plan -lock=false",
            "gh pr create --base main",
            "echo push main",
        ]:
            self.assert_allowed(command, branch="main")

    def test_main_and_flags_in_another_part(self):
        for command in [
            "git pull --ff-only origin main && git push -u origin feature-x",
            "git push origin feature-x; rm -f tmp.txt",
        ]:
            self.assert_allowed(command)

    def test_main_inside_quoted_text(self):
        self.assert_allowed('git commit -m "never git push origin main"', branch="feature-x")

    def test_short_flags_without_force(self):
        for command in ["git push -u origin feature-x", "git push -nu origin feature-x"]:
            self.assert_allowed(command)

    def test_branch_is_read_only_for_a_push(self):
        calls = []
        push_guard.check("git status && terraform plan", lambda: calls.append(1) or "main")
        self.assertEqual(calls, [])


class Ask(unittest.TestCase):
    def test_code_the_guard_cannot_read(self):
        for command in ['python -c "print(1)"', "powershell -EncodedCommand ZQBj", "$GIT push origin main"]:
            self.assertEqual(push_guard.decide(command, lambda: "feature-x")[0], "ask", command)

    def test_alias_that_runs_a_shell_command(self):
        result = push_guard.decide("git sync", lambda: "feature-x", {"sync": "!git push origin main"}.get)
        self.assertEqual(result[0], "ask")


class GitFolder(unittest.TestCase):
    """A push with git -C reads the branch and the aliases of the folder that -C names."""

    @staticmethod
    def branches(command_folder="main", **folders):
        def branch(folder=None):
            return command_folder if folder is None else folders.get(folder.replace("\\", "/"), "feature-x")
        return branch

    def test_push_into_a_folder_on_main(self):
        branch = self.branches(command_folder="feature-x", **{"../other": "main"})
        for command in ["git -C ../other push", "git -C ../other push -u origin HEAD"]:
            self.assertIsNotNone(push_guard.check(command, branch), command)

    def test_push_into_a_folder_on_a_feature_branch_while_main_is_checked_out_here(self):
        branch = self.branches(command_folder="main")
        for command in [
            "git -C ../other push -u origin feature-x",
            "cd x && git -C C:/Repos/other push -u origin feature-x",
        ]:
            self.assertIsNone(push_guard.check(command, branch), command)

    def test_push_without_git_folder_still_reads_the_folder_of_the_command(self):
        branch = self.branches(command_folder="main", **{"../other": "feature-x"})
        self.assertIsNotNone(push_guard.check("cd ../other && git push -u origin feature-x", branch))

    def test_rules_on_the_arguments_hold_with_git_folder(self):
        branch = self.branches(command_folder="feature-x")
        for command in ["git -C ../other push origin main", "git -C ../other push --force", "git -C ../other push --all"]:
            self.assertIsNotNone(push_guard.check(command, branch), command)

    def test_asks_when_the_folder_holds_a_variable(self):
        for command in ['git -C "$REPO" push', "git -C %REPO% push", 'git -C "$REPO" p']:
            self.assertEqual(push_guard.decide(command, self.branches())[0], "ask", command)

    def test_asks_for_a_command_substitution_as_the_folder(self):
        def branch(folder=None):
            return "main" if folder is None else None

        self.assertEqual(push_guard.decide("git -C `pwd` push", branch)[0], "ask")

    def test_asks_when_the_branch_cannot_be_read(self):
        def unreadable(folder=None):
            return None

        for command in ["git push -u origin feature-x", "git -C ../other push -u origin feature-x"]:
            self.assertEqual(push_guard.decide(command, unreadable)[0], "ask", command)

    def test_alias_of_the_folder_of_the_push(self):
        def alias(name, folder=None):
            return "push" if (name, folder) == ("p", "../other") else None

        branch = self.branches(command_folder="feature-x", **{"../other": "main"})
        self.assertIsNotNone(push_guard.check("git -C ../other p", branch, alias))
        self.assertIsNone(push_guard.check("git p", branch, alias))

    def test_windows_path(self):
        self.assertEqual(push_guard.windows_path("/c/Repos/Commercial-Data-Platform", windows=True), "C:/Repos/Commercial-Data-Platform")
        self.assertEqual(push_guard.windows_path("/c", windows=True), "C:/")
        self.assertEqual(push_guard.windows_path("/c/Repos/Commercial-Data-Platform", windows=False), "/c/Repos/Commercial-Data-Platform")
        self.assertEqual(push_guard.windows_path("/cx/Repos", windows=True), "/cx/Repos")
        self.assertEqual(push_guard.windows_path("../other", windows=True), "../other")

    def test_main_reads_the_branch_in_the_joined_folder(self):
        seen = []

        def branch_of(cwd):
            seen.append(cwd.replace("\\", "/"))
            return "feature-x" if cwd.replace("\\", "/").endswith("/other") else "main"

        stdin = io.StringIO(json.dumps({"cwd": "/repo", "tool_input": {"command": "git -C ../other push -u origin feature-x"}}))
        code = push_guard.main(stdin=stdin, stdout=io.StringIO(), stderr=io.StringIO(), branch_of=branch_of,
                               alias_in=lambda cwd, name: None)
        self.assertEqual(code, 0)
        self.assertEqual(len(seen), 1)
        self.assertTrue(seen[0].startswith("/repo") and seen[0].endswith("../other"), seen)


class OtherRepo(unittest.TestCase):
    """git --git-dir, git --work-tree, GIT_DIR and GIT_WORK_TREE point git at a repo that the guard does not read."""

    def test_asks_before_a_push_into_another_repo(self):
        for command in [
            "git --git-dir=../other/.git push -u origin feature-x",
            "git --git-dir ../other/.git push -u origin feature-x",
            "git --work-tree=../other push",
            "git --work-tree ../other push",
            "GIT_DIR=../other/.git git push -u origin feature-x",
            "env GIT_WORK_TREE=../other git push",
            "export GIT_DIR=../other/.git; git push",
            "$env:GIT_DIR = '../other/.git'; git push",
        ]:
            self.assertEqual(push_guard.decide(command, lambda: "feature-x")[0], "ask", command)

    def test_asks_before_an_alias_in_another_repo(self):
        self.assertEqual(push_guard.decide("git --git-dir=../other/.git p", lambda: "feature-x")[0], "ask")

    def test_blocks_a_push_that_names_main_or_forces_before_asking(self):
        for command in [
            "git --git-dir=../other/.git push origin main",
            "GIT_DIR=../other/.git git push --force",
        ]:
            self.assertEqual(push_guard.decide(command, lambda: "feature-x")[0], "block", command)

    def test_other_options_and_names_still_allow(self):
        for command in [
            "git push -u origin feature-x",
            "git -C ../other push -u origin feature-x",
            "git log --git-dir-hint",
            "echo GIT_DIRECTORY=x && git push -u origin feature-x",
        ]:
            self.assertIsNone(push_guard.decide(command, lambda folder=None: "feature-x"), command)


class Main(unittest.TestCase):
    def run_main(self, payload, branch="feature-x"):
        stdin = io.StringIO(payload if isinstance(payload, str) else json.dumps(payload))
        stderr = io.StringIO()
        code = push_guard.main(stdin=stdin, stdout=io.StringIO(), stderr=stderr, branch_of=lambda cwd: branch,
                               alias_in=lambda cwd, name: None)
        return code, stderr.getvalue()

    def test_blocks_with_exit_2_and_a_reason(self):
        code, message = self.run_main({"cwd": ".", "tool_name": "Bash", "tool_input": {"command": "git push origin main"}})
        self.assertEqual(code, 2)
        self.assertIn("Blocked by scripts/push_guard.py", message)

    def test_allows_with_exit_0(self):
        code, message = self.run_main({"cwd": ".", "tool_name": "PowerShell", "tool_input": {"command": "git push -u origin feature-x"}})
        self.assertEqual((code, message), (0, ""))

    def test_terminal_tab_uses_the_same_command_field(self):
        payload = {"cwd": ".", "tool_name": "mcp__terminal__run_in_terminal", "tool_input": {"command": "git push", "cwd": "."}}
        self.assertEqual(self.run_main(payload, branch="main")[0], 2)

    def test_asks_when_the_input_is_not_json(self):
        stdout = io.StringIO()
        code = push_guard.main(stdin=io.StringIO("not json"), stdout=stdout, stderr=io.StringIO())
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout.getvalue())["hookSpecificOutput"]["permissionDecision"], "ask")

    def test_allows_when_the_input_has_no_command(self):
        self.assertEqual(self.run_main({"cwd": ".", "tool_name": "Bash", "tool_input": {}})[0], 0)

    def test_asks_when_reading_the_branch_fails(self):
        def failing_branch(cwd):
            raise OSError("git not found")

        stdin = io.StringIO(json.dumps({"cwd": ".", "tool_input": {"command": "git push"}}))
        stdout = io.StringIO()
        code = push_guard.main(stdin=stdin, stdout=stdout, stderr=io.StringIO(), branch_of=failing_branch,
                               alias_in=lambda cwd, name: None)
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout.getvalue())["hookSpecificOutput"]["permissionDecision"], "ask")


if __name__ == "__main__":
    unittest.main()
