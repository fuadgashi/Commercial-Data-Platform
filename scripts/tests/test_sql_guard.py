"""Unit tests for scripts/sql_guard.py: blocked and allowed commands. No network, no Fabric."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sql_guard  # noqa: E402

HOST = "abc123-def456.datawarehouse.fabric.microsoft.com"
OTHER_HOST = "zzz999-yyy888.datawarehouse.fabric.microsoft.com"
ENV = {"AZURE_TOKEN_CREDENTIALS": "AzureCliCredential"}
BASE = f"sqlcmd -S {HOST} -d gold --authentication-method ActiveDirectoryDefault"


class Guard(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.rules = Path(self.folder.name, "platform.md")
        self.rules.write_text(
            f"# Architecture\n\n## SQL analytics endpoints\n\n| Workspace | SQL analytics endpoint |\n|---|---|\n| Prod | `{HOST}` |\n",
            encoding="utf-8",
        )

    def tearDown(self):
        self.folder.cleanup()

    def reason(self, command, environ=ENV):
        return sql_guard.check(command, rules_file=self.rules, environ=environ)

    def assert_blocked(self, command, environ=ENV):
        self.assertIsNotNone(self.reason(command, environ), command)

    def assert_allowed(self, command, environ=ENV):
        self.assertIsNone(self.reason(command, environ), command)


class Allowed(Guard):
    def test_commands_without_sqlcmd(self):
        for command in ["git status", "python scripts/check.py", "winget install --exact --id Microsoft.Sqlcmd"]:
            self.assert_allowed(command)

    def test_version(self):
        self.assert_allowed("sqlcmd --version")

    def test_select(self):
        self.assert_allowed(f'{BASE} -Q "SELECT COUNT(*) AS n FROM dbo.sell_in WHERE document_type = \'Credit memo\'"')

    def test_with(self):
        self.assert_allowed(f'{BASE} -Q "WITH t AS (SELECT 1 AS n) SELECT n FROM t"')

    def test_optional_flags(self):
        self.assert_allowed(f'{BASE} -W -s , -h -1 -Q "SELECT 1 AS n"')

    def test_equals_form_and_case(self):
        self.assert_allowed(
            f'sqlcmd.exe -S {HOST.upper()} -d Silver --authentication-method=activedirectorydefault -Q "select 1"'
        )

    def test_column_names_that_hold_a_write_word(self):
        self.assert_allowed(f'{BASE} -Q "SELECT update_date, created_by FROM dbo.x"')

    def test_time_literal(self):
        self.assert_allowed(f"{BASE} -Q \"SELECT 1 WHERE '12:00' > ''\"")


class Blocked(Guard):
    def test_other_endpoint(self):
        self.assert_blocked(BASE.replace(HOST, OTHER_HOST) + ' -Q "SELECT 1"')
        self.assert_blocked(BASE.replace(HOST, "evil.example.com") + ' -Q "SELECT 1"')
        self.assert_blocked(BASE.replace(HOST, HOST + ",1433") + ' -Q "SELECT 1"')

    def test_other_database(self):
        self.assert_blocked(BASE.replace("-d gold", "-d master") + ' -Q "SELECT 1"')

    def test_other_authentication(self):
        for method in ["ActiveDirectoryInteractive", "ActiveDirectoryPassword", "SqlPassword"]:
            self.assert_blocked(BASE.replace("ActiveDirectoryDefault", method) + ' -Q "SELECT 1"')

    def test_missing_flags(self):
        self.assert_blocked(f'sqlcmd -S {HOST} -d gold -Q "SELECT 1"')
        self.assert_blocked(f'sqlcmd -d gold --authentication-method ActiveDirectoryDefault -Q "SELECT 1"')
        self.assert_blocked(BASE)
        self.assert_blocked("sqlcmd")

    def test_unknown_or_repeated_flags(self):
        for extra in ["-i script.sql", "-o out.txt", "-U someone", "-P secret", "-v x=1", "-G", "-q x"]:
            self.assert_blocked(f'{BASE} {extra} -Q "SELECT 1"')
        self.assert_blocked(f'{BASE} -d silver -Q "SELECT 1"')
        self.assert_blocked(f'{BASE} -Q "SELECT 1" -Q "SELECT 2"')
        self.assert_blocked(f'{BASE} --version -Q "SELECT 1"')

    def test_bad_values_of_optional_flags(self):
        self.assert_blocked(f'{BASE} -h x -Q "SELECT 1"')
        self.assert_blocked(f'{BASE} -s ab -Q "SELECT 1"')

    def test_write_and_definition_statements(self):
        for query in [
            "INSERT INTO dbo.x VALUES (1)",
            "UPDATE dbo.x SET a = 1",
            "DELETE FROM dbo.x",
            "DROP VIEW dbo.v",
            "CREATE VIEW dbo.v AS SELECT 1 AS n",
            "EXEC sp_who",
            "GRANT SELECT ON dbo.x TO someone",
            "SELECT * INTO dbo.y FROM dbo.x",
            "WITH t AS (SELECT 1 AS n) DELETE FROM t",
            "SELECT 1; DROP TABLE dbo.x",
            "select 1 -- \n drop table x",
        ]:
            self.assert_blocked(f'{BASE} -Q "{query}"')

    def test_sqlcmd_commands_and_variables(self):
        self.assert_blocked(f'{BASE} -Q "SELECT 1 :r evil.sql"')
        self.assert_blocked(f'{BASE} -Q "SELECT 1 !! whoami"')
        self.assert_blocked(f'{BASE} -Q "SELECT $(x)"')
        self.assert_blocked(f'{BASE} -Q "SELECT `whoami`"')

    def test_token_credentials(self):
        command = f'{BASE} -Q "SELECT 1"'
        self.assert_blocked(command, environ={})
        self.assert_blocked(command, environ={"AZURE_TOKEN_CREDENTIALS": "dev"})

    def test_hidden_sqlcmd(self):
        for command in [
            f'& sqlcmd -S {HOST} -d gold --authentication-method ActiveDirectoryDefault -Q "SELECT 1"',
            f'cmd /c sqlcmd -S {HOST} -d gold -Q "DROP TABLE x"',
            f'C:\\tools\\sqlcmd.exe -S {HOST} -d gold -Q "SELECT 1"',
            f'git status && {BASE} -Q "DELETE FROM x"',
            f'env {BASE} -Q "SELECT 1"',
            f"bash -c '{BASE} -Q \"SELECT 1\"'",
        ]:
            self.assert_blocked(command)

    def test_quoted_or_escaped_program_name(self):
        for command in [
            f'"sql"cmd -S {HOST} -d gold -Q "DROP TABLE x"',
            f'sql\\cmd -S {HOST} -d gold -Q "DROP TABLE x"',
            f's`qlcmd -S {HOST} -d gold -Q "DROP TABLE x"',
        ]:
            self.assert_blocked(command)

    def test_lookup_of_the_program(self):
        for command in ["Get-Command sqlcmd", "command -v sqlcmd", "where sqlcmd"]:
            self.assert_allowed(command)

    def test_no_endpoint_in_the_rules_file(self):
        self.rules.write_text("# Architecture\n", encoding="utf-8")
        self.assert_blocked(f'{BASE} -Q "SELECT 1"')

    def test_missing_rules_file(self):
        self.rules.unlink()
        self.assert_blocked(f'{BASE} -Q "SELECT 1"')


class Main(unittest.TestCase):
    def run_main(self, payload):
        stderr = io.StringIO()
        code = sql_guard.main(stdin=io.StringIO(payload), stdout=io.StringIO(), stderr=stderr)
        return code, stderr.getvalue()

    def test_blocks_with_exit_2(self):
        code, message = self.run_main(json.dumps({"tool_input": {"command": 'sqlcmd -Q "DROP TABLE x"'}}))
        self.assertEqual(code, 2)
        self.assertIn("Blocked by scripts/sql_guard.py", message)

    def test_allows_other_commands(self):
        self.assertEqual(self.run_main(json.dumps({"tool_input": {"command": "git status"}}))[0], 0)

    def test_allows_on_bad_input(self):
        self.assertEqual(self.run_main("not json")[0], 0)
        self.assertEqual(self.run_main(json.dumps({"tool_input": {}}))[0], 0)


if __name__ == "__main__":
    unittest.main()
