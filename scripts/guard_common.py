"""Read a Bash or PowerShell command the way the shell runs the command, for the guard hooks in scripts/.

The guards decide on the commands that a shell runs, not on the text of the command line.
This module turns the text into simple commands: the name of the program and the arguments,
with quotes and escapes removed.

Two readings of every text:
- bash: a backslash escapes the next character, and a backtick starts a command substitution.
- PowerShell: a backtick escapes the next character, and a backslash is a plain character.
A guard checks every simple command of both readings, so a text that hides a command in one shell
and not in the other still meets the guard.

A simple command ends at ;, &, &&, ||, |, |&, a parenthesis or a line break.
The words of $( ) and of `` ` ` `` in the bash reading form simple commands of their own, also inside double quotes;
the words of $( ) inside double quotes in the PowerShell reading form simple commands of their own too.
Before the name of the program, the reader skips variable assignments (NAME=value) and the prefixes
env, command, builtin, exec, sudo, nohup, time, timeout, nice and xargs, with the options of the prefix,
the value of sudo -u and sudo -g, and a number or a duration such as 10 or 5s.
`command -v` and `command -V` only look a program up, so the reader returns no simple command for them.
The code of `bash -c`, `sh -c`, `zsh -c`, `pwsh -Command`, `powershell -Command` and the rest of `cmd /c` and `cmd /k`
is read again as a command, up to MAX_DEPTH levels deep.
Code that the reader cannot read as a command is opaque: the code of python -c, node -e, perl -e, ruby -e,
eval, Invoke-Expression, iex, every -EncodedCommand, a program name taken from a variable ($NAME), and a shell
(bash, sh, zsh, dash, ksh, pwsh, powershell, cmd) without -c, -Command, /c or /k, which reads code from a pipe,
a redirection or a script file.

A text with an unclosed quote raises ParseError; a guard asks the repo owner then.
"""

import json
import re
import shlex
from dataclasses import dataclass

MAX_DEPTH = 3
PREFIXES = {"env", "command", "builtin", "exec", "sudo", "nohup", "time", "timeout", "nice", "xargs"}
PREFIX_VALUE_OPTIONS = {"-u", "-g", "-n"}
NUMBER_OR_DURATION = re.compile(r"^[0-9.]+[smhd]?$")
SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
POWERSHELLS = {"pwsh", "powershell"}
SHELL_CODE_FLAGS = {"-c"}
POWERSHELL_CODE_FLAGS = {"-c", "-command"}
POWERSHELL_ENCODED_FLAGS = {"-e", "-ec", "-enc", "-encodedcommand"}
OPAQUE_CODE_FLAGS = {
    "python": {"-c"}, "python3": {"-c"}, "py": {"-c"},
    "node": {"-e", "--eval", "-p", "--print"},
    "perl": {"-e", "-E"}, "ruby": {"-e"},
}
OPAQUE_PROGRAMS = {"eval", "invoke-expression", "iex"}
SEPARATOR_CHARS = set(";|()")
SEPARATORS = {"&", "&&"}
REDIRECTIONS = {">", ">>", "<", "<<", "<<<", ">&", "&>", ">|", "&>>", "<>"}
ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
EXECUTABLE_SUFFIXES = (".exe", ".cmd", ".bat", ".ps1")


class ParseError(ValueError):
    """The text holds an unclosed quote or escape."""


@dataclass(frozen=True)
class Command:
    """One simple command: the program name in lowercase without folder and suffix, the arguments,
    the program word as written, and whether the command is plain: written at the top level of the text,
    after no &, with no prefix and no variable assignment before the program word."""

    name: str
    args: tuple
    reading: str
    word: str = ""
    plain: bool = False


def _lexer(text, reading):
    lexer = shlex.shlex(text, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    lexer.commenters = ""
    if reading == "powershell":
        lexer.escape = ""
    return lexer


# An operator character inside quotes or after an escape is plain text: the character stands in the text
# as a private character while the lexer runs, so a quoted "|" stays a word, and _restore puts the character back.
PLACEHOLDERS = {character: chr(0xE000 + index) for index, character in enumerate("&|;()<>")}
# A command substitution inside double quotes, $( ) or a pair of backticks, stays code: the reader marks the start and the end,
# and simple_commands reads the code between the marks again.
SUBSTITUTION_START, SUBSTITUTION_END = chr(0xE010), chr(0xE011)
ORIGINALS = {placeholder: character for character, placeholder in PLACEHOLDERS.items()}
ORIGINALS.update({SUBSTITUTION_START: "$(", SUBSTITUTION_END: ")"})


def _restore(word):
    return "".join(ORIGINALS.get(character, character) for character in word)


def _mark_plain(text, reading):
    """Replace every operator character inside quotes or after an escape with a placeholder, and mark every command
    substitution inside double quotes; in the bash reading, a backtick outside quotes separates commands."""
    escape = "\\" if reading == "bash" else "`"
    out, quote, index, depth, backtick_open = [], None, 0, 0, False
    while index < len(text):
        character = text[index]
        following = text[index + 1] if index + 1 < len(text) else ""
        if quote == '"' and character == "$" and following == "(":
            out.append(SUBSTITUTION_START)
            depth += 1
            index += 2
            continue
        if quote == '"' and character == ")" and depth:
            out.append(SUBSTITUTION_END)
            depth -= 1
            index += 1
            continue
        if reading == "bash" and character == "`" and quote != "'":
            if quote == '"':
                out.append(SUBSTITUTION_END if backtick_open else SUBSTITUTION_START)
                backtick_open = not backtick_open
            else:
                out.append(" ; ")
            index += 1
            continue
        if character == escape and following and quote != "'":
            if following in PLACEHOLDERS:
                out.append(PLACEHOLDERS[following])
            elif reading == "bash":
                out.append(character + following)
            else:
                out.append(following)
            index += 2
            continue
        if quote and character == quote:
            quote = None
        elif not quote and character in "'\"":
            quote = character
        elif quote and character in PLACEHOLDERS:
            character = PLACEHOLDERS[character]
        out.append(character)
        index += 1
    return "".join(out)


def _tokens(text, reading):
    """Split the text into words and operators for one reading."""
    text = text.replace("\r\n", "\n").replace("\n", " ; ")
    try:
        return list(_lexer(_mark_plain(text, reading), reading))
    except ValueError as error:
        raise ParseError(str(error)) from error


def _is_operator(token):
    return bool(token) and all(character in "&|;()<>" for character in token)


def _groups(tokens):
    """Split the words into simple commands at the separators, and drop redirections with their targets.

    Returns (words, after_ampersand) for every simple command: after_ampersand tells whether the command
    follows a single &, the PowerShell call operator or a bash background command."""
    groups, current, skip_next, after_ampersand = [], [], False, False
    for token in tokens:
        if skip_next:
            skip_next = False
            continue
        if token == "$":
            continue
        if _is_operator(token):
            if token in REDIRECTIONS:
                skip_next = True
                continue
            if token in SEPARATORS or SEPARATOR_CHARS & set(token):
                if current:
                    groups.append((current, after_ampersand))
                current = []
                after_ampersand = token == "&"
                continue
        current.append(token)
    if current:
        groups.append((current, after_ampersand))
    return groups


def program_name(word):
    """The program name of a word: lowercase, without folder and without .exe, .cmd, .bat or .ps1."""
    name = re.split(r"[\\/]", word)[-1].lower()
    for suffix in EXECUTABLE_SUFFIXES:
        if name.endswith(suffix):
            return name[: -len(suffix)]
    return name


def _strip_prefixes(words):
    """Return the words from the program name on, or [] when the words only look a program up."""
    index = 0
    while index < len(words):
        word = words[index]
        if ASSIGNMENT.match(word):
            index += 1
            continue
        name = program_name(word)
        if name == "command" and index + 1 < len(words) and words[index + 1] in ("-v", "-V"):
            return []
        if name in PREFIXES:
            index += 1
            while index < len(words):
                option = words[index]
                if option in PREFIX_VALUE_OPTIONS:
                    index += 2
                elif option.startswith("-") or NUMBER_OR_DURATION.match(option):
                    index += 1
                else:
                    break
            continue
        return words[index:]
    return []


def _code_after(args, flags):
    """The argument after the first flag in flags, compared without case, or None."""
    for index, arg in enumerate(args):
        if arg.lower() in flags and index + 1 < len(args):
            return args[index + 1]
    return None


def _substitutions(words):
    """Return the code of every marked command substitution in the words, with the plain characters put back."""
    found = []
    for word in words:
        start = word.find(SUBSTITUTION_START)
        while start != -1:
            level, index = 1, start + 1
            while index < len(word) and level:
                level += {SUBSTITUTION_START: 1, SUBSTITUTION_END: -1}.get(word[index], 0)
                index += 1
            found.append(_restore(word[start + 1 : index - 1 if level == 0 else index]))
            start = word.find(SUBSTITUTION_START, index)
    return found


def simple_commands(text, depth=0):
    """Return every simple command of both readings of the text, and the code that runs inside a shell."""
    found = []
    for reading in ("bash", "powershell"):
        for group, after_ampersand in _groups(_tokens(text, reading)):
            if depth < MAX_DEPTH:
                for code in _substitutions(group):
                    for inner in simple_commands(code, depth + 1):
                        if inner not in found:
                            found.append(inner)
            group = [_restore(word) for word in group]
            words = _strip_prefixes(group)
            if not words:
                continue
            plain = depth == 0 and not after_ampersand and len(words) == len(group)
            command = Command(program_name(words[0]), tuple(words[1:]), reading, words[0], plain)
            if command not in found:
                found.append(command)
            if depth >= MAX_DEPTH:
                continue
            code = None
            if command.name in SHELLS:
                code = _code_after(command.args, SHELL_CODE_FLAGS)
            elif command.name in POWERSHELLS:
                code = _code_after(command.args, POWERSHELL_CODE_FLAGS)
            elif command.name == "cmd":
                for index, arg in enumerate(command.args):
                    if arg.lower() in ("/c", "/k"):
                        code = " ".join(command.args[index + 1:])
                        break
            if code:
                for inner in simple_commands(code, depth + 1):
                    if inner not in found:
                        found.append(inner)
    return found


def opaque_reason(commands):
    """Return why a simple command runs code that the guards cannot read, or None."""
    for command in commands:
        if command.name.startswith("$"):
            return f"{command.name} runs a program from a variable that the guards cannot read"
        if command.name in OPAQUE_PROGRAMS:
            return f"{command.name} runs code that the guards cannot read"
        flags = OPAQUE_CODE_FLAGS.get(command.name)
        if flags and _code_after(command.args, flags) is not None:
            return f"{command.name} runs inline code that the guards cannot read"
        if command.name in POWERSHELLS and _code_after(command.args, POWERSHELL_ENCODED_FLAGS) is not None:
            return f"{command.name} runs an encoded command that the guards cannot read"
        if command.name in SHELLS and _code_after(command.args, SHELL_CODE_FLAGS) is None:
            return f"{command.name} runs code from a pipe, a redirection or a script file that the guards cannot read"
        if command.name in POWERSHELLS and _code_after(command.args, POWERSHELL_CODE_FLAGS) is None:
            return f"{command.name} runs code from a pipe, a redirection or a script file that the guards cannot read"
        if command.name == "cmd" and not any(arg.lower() in ("/c", "/k") for arg in command.args):
            return "cmd runs code from a pipe, a redirection or a script file that the guards cannot read"
    return None


def has_expansion(text):
    """Report whether the text holds a $ or a backtick: a variable, a substitution or a PowerShell escape."""
    return "$" in text or "`" in text


def has_redirection(text):
    """Report whether the text holds < or >."""
    return "<" in text or ">" in text


def run_hook(name, decide, stdin, stdout, stderr):
    """Run one guard as a PreToolUse hook and return the exit code.

    decide(command, data) returns None to allow, ("block", reason) or ("ask", reason).
    A block prints the reason on stderr and returns 2.
    An ask, a hook input that is no JSON, a command that the reader cannot read and every error
    print the decision "ask" on stdout and return 0.
    A hook input without a command returns 0: no command, nothing to guard.
    """
    try:
        data = json.load(stdin)
    except Exception as error:
        ask(f"scripts/{name} could not read the hook input: {type(error).__name__}", stdout)
        return 0
    tool_input = data.get("tool_input") if isinstance(data, dict) else None
    command = tool_input.get("command") if isinstance(tool_input, dict) else None
    if not isinstance(command, str):
        return 0
    try:
        result = decide(command, data)
    except ParseError:
        result = ("ask", "the command holds an unclosed quote")
    except Exception as error:
        result = ("ask", f"the guard failed: {type(error).__name__}")
    if result is None:
        return 0
    decision, reason = result
    if decision == "block":
        print(f"Blocked by scripts/{name}: {reason}", file=stderr)
        return 2
    ask(f"scripts/{name}: {reason}", stdout)
    return 0


def ask(reason, stdout):
    """Print the PreToolUse decision "ask" with the reason, as scripts/fabric_guard.py does."""
    json.dump({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "ask",
        "permissionDecisionReason": reason,
    }}, stdout)
