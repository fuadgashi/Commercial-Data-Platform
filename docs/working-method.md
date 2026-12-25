# From a request to a proven result

[← README](../README.md)

I work with Claude Code. It drafts, edits and tests. I decide what changes, approve every step that writes something, and merge. This page shows how that
stays under control.

It is about the tool I build with. The assistant in the app is something else: see [app.md](app.md#ai-assistant).

These are the rules of the private repository, shortened. The settings and the guards are in this copy and work.

## One change, step by step

| Step | Who | What happens |
|---|---|---|
| 1. Request | I | describe the problem or the wish |
| 2. Read | Claude Code | reads the rule, the code and, for a Fabric item, its current state in Fabric |
| 3. Propose | Claude Code | shows the state now and the state after, whether the step can be undone, and what it costs |
| 4. **Approve** | I | say yes, or change the proposal |
| 5. Edit and test | Claude Code | edits on a branch and runs the checks; a failed check is fixed and run again |
| 6. **Ask for the commit** | I | this covers the commit, the push of the branch and the pull request |
| 7. Pull request | Claude Code | writes what changed, which decision it follows and what was verified; GitHub runs the checks again |
| 8. **Review and merge** | I | only I merge |
| 9. Release | depends on the item | see [from a change to production](release.md) |
| 10. Read back | Claude Code | reads the result from Fabric and compares it with what was approved in step 4 |

A change to a notebook also runs in the Dev workspace before the pull request, with its branch switched there by hand.

## What a yes covers

A yes covers the change that was shown and nothing else. When the work turns out different, Claude Code asks again.

Three approvals cover more than one step, so that the rule stays usable: the request for a commit (step 6), the merge of a change to the model or the report, which also approves its
release, and the report that a merge is done, which covers updating the local copy. In this copy a release starts only by hand.

## The guards

A written rule can be forgotten, so the risky part is also enforced, in two layers.

**Permission rules** in `.claude/settings.json`. Reading is allowed. Edits, Git and GitHub commands that write, and every Azure or SQL command ask first. Some commands are refused: a push to
`main`, a forced push, a merge of a pull request, a change of the Azure account, a release from a computer. A refusal is checked before anything else
[[claude-permissions]](sources.md#claude-permissions).

**Guard scripts** that run before a command does. A rule compares text; a guard reads the command the way the shell would.

| Script | Does |
|---|---|
| `scripts/push_guard.py` | blocks a push to `main` and a forced push, also behind quotes, an alias, a second command or another folder |
| `scripts/fabric_guard.py` | asks before every Fabric tool that is not on the list of reading tools, so a tool that a later version adds asks as well |
| `scripts/az_guard.py` | blocks every Azure command except a short list of calls that read Fabric, or refresh and query a model |
| `scripts/sql_guard.py` | lets a query only read, and only on an endpoint that [platform.md](platform.md#the-sql-endpoint) names |
| `scripts/guard_common.py` | splits a Bash or PowerShell command into the programs that it runs |

`git push origin HEAD:ma\in` is blocked, because Bash runs it as a push to `main`. `git push -u origin my-branch` passes to the permission rules, which ask.

When a guard meets something that it cannot read, it asks. When it cannot start, the command is blocked
[[claude-hooks]](sources.md#claude-hooks). The tests are in `scripts/tests/`.

## Reading the result back

A success message is not proof. After a change in Fabric, the item is read again and compared with what was approved.

The release does this for the model: it waits for the refresh that it started itself and does not accept an older success ([release.md](release.md#the-model-and-the-reports)). For
everything else it is a rule that Claude Code follows; no script enforces it.

## When something goes wrong

A merged change is undone with a pull request that reverts it, so the history shows both. A release stops at the first step that fails.

## What this does not do

- **It is not a security boundary.** The guards catch mistakes of Claude Code. What a person or a service can reach is decided by the access rights ([security.md](security.md)).
- **It does not replace branch protection.** The guards only see commands of Claude Code, not those of a person.
- **A guard does not see everything.** It reads the command, not the content of a script that the command starts.
- **It costs time.** Every change needs answers from me. For work on a client's production system I accept that.
