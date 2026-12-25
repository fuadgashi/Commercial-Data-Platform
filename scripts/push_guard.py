"""Block a git push that changes main on GitHub or forces a branch, before Claude Code runs a Bash,
PowerShell or terminal-tab command: a second layer next to the deny rules in .claude/settings.json.

Reads the command with scripts/guard_common.py, so quotes, escapes, prefixes and shell code meet the guard.
A git command is a push when the first word after the global options of git is push,
or an alias of git that starts with push.
Blocks a push that:
- names main as a branch: main, refs/heads/main, +main, :main, HEAD:main or <branch>:main;
- forces: --force, --force-with-lease, --force-if-includes, -f in any group of short flags such as -fu,
  or a refspec that starts with +;
- uses --all, --mirror or --prune;
- runs while main is checked out in the folder of the push: the folder that git -C names,
  joined to the folder of the command, else the folder of the command.
Reads the git aliases in the same folder as the branch.
Blocks git -c that defines an alias, and asks before an alias that runs a shell command (!).
Asks before code that the reader cannot read, such as python -c or a program from a variable,
before a git command whose -C folder holds $, % or a backtick, and before a push whose branch the guard
cannot read.
Asks before a git command that points git at another repo with --git-dir or --work-tree, or in a command
that sets GIT_DIR or GIT_WORK_TREE, after the checks that block a push.
On Windows, reads a Git Bash folder such as /c/Repos as C:/Repos.
Exit 2 with the reason on stderr blocks the command; the decision "ask" on stdout asks the repo owner.
"""

import os
import re
import subprocess
import sys

import guard_common

GLOBAL_VALUE_OPTIONS = {"-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}
BLOCKED_FLAGS = {"--all", "--mirror", "--prune"}
FORCE_FLAGS = ("--force", "--force-with-lease", "--force-if-includes")
MAIN_REFS = {"main", "refs/heads/main"}
UNREADABLE_FOLDER_CHARACTERS = ("$", "%", "`")
REPO_OPTIONS = ("--git-dir", "--work-tree")
REPO_VARIABLE = re.compile(r"\bGIT_(?:DIR|WORK_TREE)\s*=", re.IGNORECASE)


def git_subcommand(args):
    """Return (subcommand, the arguments after the subcommand, the values of -c, the values of -C) of a git command."""
    configs = []
    folders = []
    index = 0
    while index < len(args):
        arg = args[index]
        if arg in GLOBAL_VALUE_OPTIONS:
            if index + 1 < len(args):
                if arg == "-c":
                    configs.append(args[index + 1])
                elif arg == "-C":
                    folders.append(args[index + 1])
            index += 2
            continue
        if arg.startswith("-"):
            index += 1
            continue
        return arg.lower(), list(args[index + 1:]), configs, folders
    return None, [], configs, folders


def repo_option(args):
    """Return --git-dir or --work-tree when a global option of the git command points git at another repo, or None."""
    index = 0
    while index < len(args):
        arg = args[index]
        for option in REPO_OPTIONS:
            if arg == option or arg.startswith(option + "="):
                return option
        if arg in GLOBAL_VALUE_OPTIONS:
            index += 2
            continue
        if arg.startswith("-"):
            index += 1
            continue
        return None
    return None


def other_repo_reason(option, variable):
    """Return why git runs in a repo that the guard does not read, or None."""
    if option:
        return f"git {option} points git at a repo that the guard does not read"
    if variable:
        name = variable.group(0).rstrip(" =")
        return f"the command sets {name}, which points git at a repo that the guard does not read"
    return None


def windows_path(path, windows=os.name == "nt"):
    """Return a Git Bash folder such as /c/Repos as C:/Repos on Windows, and any other folder unchanged."""
    match = re.match(r"^/([A-Za-z])(/|$)", path)
    if windows and match:
        return f"{match.group(1).upper()}:/{path[3:]}"
    return path


def git_folder(folders):
    """Return the folder that the values of git -C name, relative to the folder of the command:
    None without -C, or ("unreadable", value) when a value holds $, % or a backtick."""
    if not folders:
        return None
    for folder in folders:
        if any(character in folder for character in UNREADABLE_FOLDER_CHARACTERS):
            return ("unreadable", folder)
    return os.path.join(*(windows_path(os.path.expanduser(folder)) for folder in folders))


def names_main(arg):
    """Report whether a push argument names main as a source or a target."""
    for side in arg.lstrip("+").split(":"):
        if side.lower() in MAIN_REFS:
            return True
    return False


def push_reason(push_args):
    """Return why the arguments of a push block the push, or None."""
    for arg in push_args:
        lower = arg.lower()
        if lower.startswith("--"):
            if lower.split("=", 1)[0] in FORCE_FLAGS:
                return f"the push uses {arg}"
            if lower.split("=", 1)[0] in BLOCKED_FLAGS:
                return f"the push uses {arg}"
            continue
        if arg.startswith("-"):
            if "f" in arg[1:]:
                return f"the push forces with {arg}"
            continue
        if arg.startswith("+"):
            return f"the push forces with the refspec {arg}"
        if names_main(arg):
            return f"the push names main: {arg}"
    return None


def no_alias(name):
    return None


def decide(command, current_branch, alias_of=no_alias):
    """Return None to allow, ("block", reason) or ("ask", reason).

    current_branch() returns the branch of the folder of the command, and current_branch(folder) the branch
    of folder, relative to the folder of the command; either returns None when the branch cannot be read.
    decide calls current_branch at most once for each folder, and only for a push.
    alias_of(name) returns the value of the git alias name in the folder of the command,
    and alias_of(name, folder) in folder, or None.
    """
    commands = guard_common.simple_commands(command)
    variable = REPO_VARIABLE.search(command)
    branches = {}
    for git in (c for c in commands if c.name == "git"):
        subcommand, rest, configs, folders = git_subcommand(git.args)
        for config in configs:
            if config.lower().startswith("alias."):
                return "block", f"git -c defines an alias: {config}"
        folder = git_folder(folders)
        if subcommand and isinstance(folder, tuple):
            return "ask", f"git -C names a folder that the guard cannot read: {folder[1]}"
        other_repo = other_repo_reason(repo_option(git.args), variable)
        if subcommand and subcommand != "push" and other_repo:
            return "ask", other_repo
        if subcommand and subcommand != "push":
            expansion = alias_of(subcommand) if folder is None else alias_of(subcommand, folder)
            if expansion:
                if expansion.startswith("!"):
                    return "ask", f"the git alias {subcommand} runs a shell command"
                words = expansion.split()
                if words and words[0].lower() == "push":
                    subcommand, rest = "push", words[1:] + rest
        if subcommand != "push":
            continue
        reason = push_reason(rest)
        if reason:
            return "block", reason
        if other_repo:
            return "ask", other_repo
        if folder not in branches:
            branches[folder] = current_branch() if folder is None else current_branch(folder)
        branch = branches[folder]
        if branch is None:
            return "ask", "the guard cannot read the branch of the folder of the push"
        if branch == "main":
            return "block", "the push runs while main is checked out"
    opaque = guard_common.opaque_reason(commands)
    if opaque:
        return "ask", opaque
    return None


def check(command, current_branch, alias_of=no_alias):
    """Return the reason to block the command, or None."""
    result = decide(command, current_branch, alias_of)
    return result[1] if result and result[0] == "block" else None


def current_branch(cwd):
    """Return the branch of the folder cwd, "" when no branch is checked out, or None when git fails."""
    result = subprocess.run(["git", "-C", cwd, "branch", "--show-current"], capture_output=True, text=True, timeout=5)
    return result.stdout.strip() if result.returncode == 0 else None


def git_alias(cwd, name):
    result = subprocess.run(["git", "-C", cwd, "config", "--get", f"alias.{name}"], capture_output=True, text=True, timeout=5)
    return result.stdout.strip() if result.returncode == 0 else None


def main(stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr, branch_of=current_branch, alias_in=git_alias):
    def hook_decide(command, data):
        tool_input = data.get("tool_input") or {}
        cwd = os.path.join(data.get("cwd") or ".", os.path.expanduser(tool_input.get("cwd") or "."))
        def folder_of(folder):
            return cwd if folder is None else os.path.join(cwd, folder)

        def branch(folder=None):
            return branch_of(folder_of(folder))

        def alias(name, folder=None):
            return alias_in(folder_of(folder), name)

        return decide(command, branch, alias)

    return guard_common.run_hook("push_guard.py", hook_decide, stdin, stdout, stderr)


if __name__ == "__main__":
    sys.exit(main())
