"""Unit tests for scripts/az_guard.py: blocked and allowed commands. No network, no Azure."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import az_guard  # noqa: E402

FABRIC = "https://api.fabric.microsoft.com"
POWERBI = "https://api.powerbi.com/v1.0/myorg"
RESOURCE = "--resource https://analysis.windows.net/powerbi/api"
MODEL = f"{POWERBI}/groups/11111111-2222-3333-4444-555555555555/datasets/a2eee8bd-e9e5-5b0e-ac67-bc2090da3893"


class Blocked(unittest.TestCase):
    def assert_blocked(self, command):
        self.assertIsNotNone(az_guard.check(command), command)

    def test_azure_commands_other_than_the_two_allowed(self):
        for command in [
            "az login",
            "az logout",
            "az account set --subscription x",
            "az account list",
            "az account get-access-token",
            "az group list",
            "az",
            "AZ LOGIN",
        ]:
            self.assert_blocked(command)

    def test_az_rest_without_a_fabric_url(self):
        for command in [
            "az rest --method get --url https://management.azure.com/subscriptions?api-version=2020-01-01",
            "az rest --method get --url x",
            "az rest --method get",
            "az rest",
        ]:
            self.assert_blocked(command)

    def test_az_rest_with_another_method(self):
        for method in ["post", "put", "patch", "delete", "head", "POST", "options"]:
            self.assert_blocked(f"az rest --method {method} --url {FABRIC}/v1/workspaces")
            self.assert_blocked(f"az rest -m {method} --url {FABRIC}/v1/workspaces")

    def test_az_rest_without_an_explicit_method(self):
        self.assert_blocked(f"az rest --url {FABRIC}/v1/workspaces")
        self.assert_blocked(f"az rest --resource {FABRIC} --url {FABRIC}/v1/capacities")

    def test_az_rest_with_a_method_given_twice(self):
        self.assert_blocked(f"az rest --method get --method delete --url {FABRIC}/v1/workspaces")

    def test_az_rest_with_another_host(self):
        for url in [
            f"{FABRIC}.evil.com/v1/workspaces",
            "https://api.fabric.microsoft.com" + "@" + "evil.com/v1/workspaces",
            "https://evil.com/api.fabric.microsoft.com",
            "http://api.fabric.microsoft.com/v1/workspaces",
            "https://api.fabric.microsoft.com:8443/v1/workspaces",
            "https://user:pass" + "@" + "api.fabric.microsoft.com/v1/workspaces",
            "https://api.fabric.microsoft.com\\" + "@" + "evil.com/v1/workspaces",
            "/v1/workspaces",
        ]:
            self.assert_blocked(f"az rest --method get --url {url}")

    def test_az_rest_with_another_resource(self):
        self.assert_blocked(f"az rest --method get --resource https://management.azure.com --url {FABRIC}/v1/workspaces")

    def test_az_rest_with_another_flag(self):
        for flags in [
            "--body {}",
            "--body @file.json",
            "--headers Authorization=x",
            "--skip-authorization-header",
            "--debug",
            "--verbose",
            "--output-file out.json",
            "--output unknown",
        ]:
            self.assert_blocked(f"az rest --method get --url {FABRIC}/v1/workspaces {flags}")

    def test_az_rest_with_a_repeated_flag(self):
        self.assert_blocked(f"az rest --method get --url {FABRIC}/v1/workspaces --url {FABRIC}/v1/capacities")

    def test_az_rest_with_a_variable_or_a_substitution(self):
        for command in [
            f"az rest --method get --url {FABRIC}/v1/$(az account get-access-token)",
            f"az rest --method get --url {FABRIC}/v1/$workspaceId",
            f"az rest --method get --url {FABRIC}/v1/`id`",
            f"az rest --method get --url \"{FABRIC}/v1/workspaces\" --query \"$(az login)\"",
        ]:
            self.assert_blocked(command)

    def test_az_rest_with_a_redirection(self):
        self.assert_blocked(f"az rest --method get --url {FABRIC}/v1/workspaces > out.json")

    def test_az_rest_behind_a_prefix_or_a_wrapper(self):
        for command in [
            f"& az rest --method get --url {FABRIC}/v1/workspaces",
            f"env az rest --method get --url {FABRIC}/v1/workspaces",
            f"bash -c \"az rest --method get --url {FABRIC}/v1/workspaces\"",
            f"pwsh -Command 'az rest --method get --url {FABRIC}/v1/workspaces'",
        ]:
            self.assert_blocked(command)

    def test_allowed_az_rest_chained_with_a_blocked_command(self):
        for command in [
            f"az rest --method get --url {FABRIC}/v1/workspaces && az rest --method delete --url {FABRIC}/v1/fabric/1",
            f"az rest --method get --url {FABRIC}/v1/workspaces; az login",
            f"az rest --method get --url {FABRIC}/v1/workspaces || az account get-access-token",
        ]:
            self.assert_blocked(command)

    def test_role_assignments_without_query(self):
        self.assert_blocked(f"az rest --method get --url {FABRIC}/v1/fabric/1/roleAssignments")
        self.assert_blocked(f"az rest --method get --url {FABRIC}/v1/fabric/1/roleAssignments --output json")

    def test_quoted_or_escaped_program_name(self):
        for command in ['"a"z login', "a\\z login", "a`z login", "'az' login", "a\"z\" account get-access-token"]:
            self.assert_blocked(command)

    def test_power_bi_admin_paths_and_users_in_the_query_string(self):
        for url in [
            f"{POWERBI}/admin/groups",
            f"{POWERBI}/admin/activityevents",
            f"{POWERBI}/admin/groups?%24top=10&%24expand=users",
            f"{POWERBI}/groups?%24expand=users",
            f"{POWERBI}/groups/1/Users",
        ]:
            self.assert_blocked(f'az rest --method get --url "{url}" {RESOURCE}')

    def test_host_in_a_command_that_writes_or_sends(self):
        for command in [
            f"echo {FABRIC}/v1/workspaces | xargs curl",
            f"sed -i s/x/y/ {FABRIC}",
            f"wget {POWERBI}/groups",
        ]:
            self.assert_blocked(command)

    def test_other_clients_of_the_fabric_api(self):
        for command in [
            f"curl {FABRIC}/v1/workspaces",
            f"Invoke-RestMethod -Uri {FABRIC}/v1/capacities",
            "python -c \"import requests; requests.get('https://api.fabric.microsoft.com/v1/workspaces')\"",
        ]:
            self.assert_blocked(command)

    def test_global_names_and_prefixes(self):
        for command in [
            "az.cmd group list",
            "az.exe login",
            "& az login",
            '& "C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd" login',
            "env az login",
        ]:
            self.assert_blocked(command)

    def test_chains_and_wrappers(self):
        for command in [
            "az account show && az rest --method delete --url x",
            "az account show; az login",
            "az account show || az login",
            "echo x | az login",
            "az account show\naz login",
            'bash -c "az login"',
            "pwsh -Command 'az login'",
            "echo $(az account get-access-token)",
            "az account show $(az rest --url x)",
            "$token = (az account get-access-token)",
        ]:
            self.assert_blocked(command)


class Allowed(unittest.TestCase):
    def assert_allowed(self, command):
        self.assertIsNone(az_guard.check(command), command)

    def test_account_show(self):
        for command in [
            "az account show",
            "AZ ACCOUNT SHOW",
            "az account show --query user.name --output tsv",
            "az.cmd account show",
            "az account show && git status",
            "[ -n \"$FABRIC_UPN\" ] && [ \"$AZURE_CONFIG_DIR\" = \"$USERPROFILE\\\\.azure-fabric\" ] && [ -z \"$AZURE_CLIENT_ID\" ] && "
            "[ \"$(az account show --query user.name -o tsv)\" = \"$FABRIC_UPN\" ] && echo match || echo differ",
        ]:
            self.assert_allowed(command)

    def test_az_rest_get_against_the_fabric_api(self):
        for command in [
            f"az rest --method get --url {FABRIC}/v1/workspaces",
            f"az rest --method get --url \"{FABRIC}/v1/workspaces?continuationToken=abc\"",
            f"az rest --method get --resource {FABRIC} --url {FABRIC}/v1/capacities",
            f"az rest --method get --resource {FABRIC}/ --url {FABRIC}/v1/capacities",
            f"az rest -m get -u {FABRIC}/v1/workspaces",
            f"az rest --method=get --url={FABRIC}/v1/workspaces",
            f"AZ REST --METHOD GET --URL {FABRIC}/v1/workspaces",
            f"az.cmd rest --method get --url {FABRIC}/v1/workspaces",
            f"az rest --method get --url {FABRIC}/v1/workspaces --output json",
            f"az rest --method get --url {FABRIC}/v1/workspaces -o tsv",
            f"az rest --method get --url {FABRIC}/v1/fabric/1/roleAssignments --query \"value[].{{role:role,type:principal.type}}\" --output json",
            f"az rest --method get --url {FABRIC}/v1/workspaces && git status",
        ]:
            self.assert_allowed(command)

    def test_commands_without_az(self):
        for command in [
            "git status",
            "python scripts/check.py",
            "python -m unittest discover -b -s scripts/tests",
            "gh pr create --base main",
            "echo hello",
            "ls azure-notes",
            "pip install azure-cli",
            "azcopy --version",
            "curl https://learn.microsoft.com/fabric",
            "command -v az",
            "Get-Command az",
        ]:
            self.assert_allowed(command)

    def test_az_as_a_value(self):
        self.assert_allowed(f"az rest --method get --url {FABRIC}/v1/workspaces --query az")

    def test_host_in_a_read_only_tool(self):
        for command in [
            "grep -rn api.fabric.microsoft.com docs/",
            "rg api.powerbi.com reference/",
            "cat reference/microsoft.md | grep api.fabric.microsoft.com",
            "git log -S api.fabric.microsoft.com",
            "Select-String -Path docs/*.md -Pattern api.powerbi.com",
        ]:
            self.assert_allowed(command)


class Ask(unittest.TestCase):
    def test_code_the_guard_cannot_read(self):
        for command in ['python -c "print(1)"', "powershell -EncodedCommand ZQBj", "eval \"$X\""]:
            self.assertEqual(az_guard.decide(command)[0], "ask", command)

    def test_host_in_unreadable_code_still_blocks(self):
        self.assertEqual(az_guard.decide(f"python -c \"print('{FABRIC}')\"")[0], "block")


class Scripts(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def write(self, name, text):
        (Path(self.folder.name) / name).write_text(text, encoding="utf-8")

    def decide(self, command):
        return az_guard.decide(command, self.folder.name)

    def test_script_that_names_the_fabric_api_blocks(self):
        self.write("export.py", f"URL = '{FABRIC}/v1/workspaces'\n")
        self.assertEqual(self.decide("python export.py")[0], "block")

    def test_script_that_names_a_sql_analytics_endpoint_blocks(self):
        self.write("query.py", "SERVER = 'abc-def.datawarehouse.fabric.microsoft.com'\n")
        self.assertEqual(self.decide("python3 -u query.py --all")[0], "block")

    def test_script_that_names_the_power_bi_api_blocks(self):
        self.write("refresh.py", f"URL = '{POWERBI}/groups'\n")
        self.assertEqual(self.decide("py -3 refresh.py")[0], "block")

    def test_script_without_a_host_runs(self):
        self.write("tidy.py", "print('tidy')\n")
        self.assertIsNone(self.decide("python tidy.py"))

    def test_module_run_reads_no_file(self):
        self.assertIsNone(self.decide("python -m unittest discover -b -s scripts/tests"))

    def test_missing_script_runs(self):
        self.assertIsNone(self.decide("python missing.py"))


class PowerBiBlocked(unittest.TestCase):
    def assert_blocked(self, command):
        self.assertIsNotNone(az_guard.check(command), command)

    def test_writing_methods_other_than_post(self):
        for method in ["delete", "patch", "put", "DELETE"]:
            self.assert_blocked(f"az rest --method {method} --url {MODEL} {RESOURCE}")

    def test_post_on_a_path_that_gate_2_does_not_name(self):
        for path in [
            f"{MODEL}/users",
            f"{MODEL}/Default.TakeOver",
            f"{MODEL}/Default.UpdateParameters",
            f"{MODEL}/Default.UpdateDatasources",
            f"{MODEL}/Default.SetAllConnections",
            f"{MODEL}/refreshes/extra",
            f"{POWERBI}/groups/11111111-2222-3333-4444-555555555555/users",
            f"{POWERBI}/groups/11111111-2222-3333-4444-555555555555/imports",
            f"{POWERBI}/groups",
            f"{POWERBI}/datasets/a2eee8bd-e9e5-5b0e-ac67-bc2090da3893/refreshes",
        ]:
            self.assert_blocked(f"az rest --method post --url {path} {RESOURCE}")

    def test_get_of_users(self):
        for path in [
            f"{POWERBI}/groups/11111111-2222-3333-4444-555555555555/users",
            f"{POWERBI}/admin/groups/11111111-2222-3333-4444-555555555555/Users",
        ]:
            self.assert_blocked(f"az rest --method get --url {path} {RESOURCE}")

    def test_get_outside_myorg(self):
        self.assert_blocked(f"az rest --method get --url https://api.powerbi.com/v1.0/other/groups {RESOURCE}")

    def test_without_or_with_another_resource(self):
        self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes")
        self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes --resource https://management.azure.com")
        self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes --resource {FABRIC}")

    def test_another_host(self):
        for url in [
            "https://api.powerbi.com.evil.com/v1.0/myorg/groups",
            "http://api.powerbi.com/v1.0/myorg/groups",
            "https://api.powerbi.com:8443/v1.0/myorg/groups",
            "https://user:pass" + "@" + "api.powerbi.com/v1.0/myorg/groups",
            "https://evil.com/api.powerbi.com/v1.0/myorg/groups",
        ]:
            self.assert_blocked(f"az rest --method get --url {url} {RESOURCE}")

    def test_body_with_get_and_other_flags(self):
        for flags in ["--body {}", "--headers Authorization=x", "--skip-authorization-header", "--output-file out.json"]:
            self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes {RESOURCE} {flags}")

    def test_repeated_flag_variable_and_substitution(self):
        for command in [
            f"az rest --method post --method delete --url {MODEL}/refreshes {RESOURCE}",
            f"az rest --method get --url {MODEL}/refreshes?$top=1 {RESOURCE}",
            f"az rest --method get --url {MODEL}/`id` {RESOURCE}",
        ]:
            self.assert_blocked(command)

    def test_allowed_call_chained_with_a_blocked_command(self):
        self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes {RESOURCE} && az login")
        self.assert_blocked(f"az rest --method get --url {MODEL}/refreshes {RESOURCE}; az rest --method delete --url {MODEL} {RESOURCE}")

    def test_other_clients_of_the_power_bi_api(self):
        for command in [
            f"curl {MODEL}/refreshes",
            f"Invoke-RestMethod -Uri {MODEL}/refreshes",
        ]:
            self.assert_blocked(command)


class PowerBiAllowed(unittest.TestCase):
    def assert_allowed(self, command):
        self.assertIsNone(az_guard.check(command), command)

    def test_reads(self):
        for command in [
            f"az rest --method get --url {MODEL}/refreshes {RESOURCE}",
            f"az rest --method get --url {MODEL}/refreshes {RESOURCE} --query \"value[0].status\" --output tsv",
            f"az rest --method get --url {POWERBI}/groups/11111111-2222-3333-4444-555555555555/datasets {RESOURCE}",
            f"az rest --method get --url {POWERBI}/groups/11111111-2222-3333-4444-555555555555/reports {RESOURCE}",
            f"az rest --method get --url {POWERBI}/groups --resource https://analysis.windows.net/powerbi/api/",
            f"AZ REST --METHOD GET --URL {MODEL}/refreshes {RESOURCE}",
        ]:
            self.assert_allowed(command)

    def test_refresh_and_query(self):
        for command in [
            f"az rest --method post --url {MODEL}/refreshes {RESOURCE} --body '{{\"notifyOption\":\"MailOnFailure\"}}'",
            f"az rest --method post --url {MODEL}/refreshes {RESOURCE}",
            f"az rest --method post --url {MODEL}/executeQueries {RESOURCE} --body '{{\"queries\":[{{\"query\":\"EVALUATE ROW(\\\"x\\\", 1)\"}}]}}'",
        ]:
            self.assert_allowed(command)


class IsFabricRead(unittest.TestCase):
    def test_exact_form_passes(self):
        self.assertTrue(az_guard.is_fabric_read(f"az rest --method get --url {FABRIC}/v1/workspaces"))

    def test_unbalanced_quote_fails(self):
        self.assertFalse(az_guard.is_fabric_read(f"az rest --method get --url \"{FABRIC}/v1/workspaces"))

    def test_flag_without_value_fails(self):
        self.assertFalse(az_guard.is_fabric_read(f"az rest --method get --url {FABRIC}/v1/workspaces --query"))

    def test_other_command_fails(self):
        self.assertFalse(az_guard.is_fabric_read("az account show"))


class Main(unittest.TestCase):
    def run_main(self, payload):
        stdin = io.StringIO(payload if isinstance(payload, str) else json.dumps(payload))
        stderr = io.StringIO()
        code = az_guard.main(stdin=stdin, stdout=io.StringIO(), stderr=stderr)
        return code, stderr.getvalue()

    def test_blocks_with_exit_2_and_a_reason(self):
        code, message = self.run_main({"tool_name": "Bash", "tool_input": {"command": "az login"}})
        self.assertEqual(code, 2)
        self.assertIn("Blocked by scripts/az_guard.py", message)

    def test_blocks_az_rest_with_a_writing_method(self):
        code, message = self.run_main({"tool_name": "Bash", "tool_input": {"command": f"az rest --method delete --url {FABRIC}/v1/fabric/1"}})
        self.assertEqual(code, 2)
        self.assertIn("Blocked by scripts/az_guard.py", message)

    def test_allows_with_exit_0(self):
        code, message = self.run_main({"tool_name": "PowerShell", "tool_input": {"command": "az account show"}})
        self.assertEqual((code, message), (0, ""))

    def test_allows_az_rest_get_against_the_fabric_api(self):
        code, message = self.run_main({"tool_name": "Bash", "tool_input": {"command": f"az rest --method get --url {FABRIC}/v1/workspaces"}})
        self.assertEqual((code, message), (0, ""))

    def test_terminal_tab_uses_the_same_command_field(self):
        payload = {"tool_name": "mcp__terminal__run_in_terminal", "tool_input": {"command": "az rest --url x", "cwd": "."}}
        self.assertEqual(self.run_main(payload)[0], 2)

    def test_asks_when_the_input_is_not_json(self):
        stdout = io.StringIO()
        code = az_guard.main(stdin=io.StringIO("not json"), stdout=stdout, stderr=io.StringIO())
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout.getvalue())["hookSpecificOutput"]["permissionDecision"], "ask")

    def test_allows_when_the_input_has_no_command(self):
        self.assertEqual(self.run_main({"tool_name": "Bash", "tool_input": {}})[0], 0)

    def test_allows_when_the_command_is_not_text(self):
        self.assertEqual(self.run_main({"tool_name": "Bash", "tool_input": {"command": 5}})[0], 0)


if __name__ == "__main__":
    unittest.main()
