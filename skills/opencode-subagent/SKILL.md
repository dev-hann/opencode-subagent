---
name: opencode-subagent
description: Run a coding task in a headless OpenCode session (opencode run) as a scoped subagent of OpenClaw, with a default-deny agent, worktree isolation, and a stop-and-ask relay. Use when a code change should be done by OpenCode rather than edited directly, or when the requester asks to hand a task to OpenCode.
---

# Run a coding task in OpenCode as a subagent

Everything this skill needs is in this directory: `bin/opencode-subagent.mjs` (CLI), `lib/agent.mjs` (OpenCode agent source, rendered by `install`), `lib/`, `test/`.

Let `D` be the directory containing this SKILL.md. Run the CLI with `node D/bin/opencode-subagent.mjs <command>`.

## First use in a session

1. `node D/bin/opencode-subagent.mjs doctor` must print `"ok": true`.
2. If `agent` is null, run `node D/bin/opencode-subagent.mjs install`. It writes `~/.config/opencode/agents/openclaw-subagent.md`. OpenCode reads agents only from there, so the installed file is the live one and this plugin is its source.
3. If `versionOk` is false, stop. OpenCode 1.x uses a different permission schema.
4. State the scope in one line: repo, branch, what is allowed (edits, tests), what is not (push, anything outside the repo).

## Start

Write the brief to a file (template below). Run in the background and end the turn; the process exit wakes the conversation:

```bash
node D/bin/opencode-subagent.mjs start --repo <repo> --branch <branch> --title "<title>" --brief <brief.md>
```

The command creates a git worktree on `<branch>`, runs OpenCode there with the `openclaw-subagent` agent, and prints JSON with `runDir`, `worktree`, `sessionId`, and `summary` (`status`, `finalText`, `tools`, `errors`).

Exit codes: 0 done, 10 question, 20 blocked, 21 timeout, 2 not finished, 1 to 5 setup or run error.

## Relay

- **`status: "question"`**: relay the question and its options as a lettered list (A/B/C) in the reply. Never call `ask_user` inside exec. Continue the same session with the answer:
  `node D/bin/opencode-subagent.mjs continue --run <runDir> --message "<answer>"`
- **`status: "blocked"`**: show which command or action was blocked and why, then ask before allowing. To allow, add the command to the shell allowlist in `lib/agent.mjs`, run `install`, and continue. For a one-off, run the command yourself in the worktree and pass the output back with `continue`.
- **`status: "done"`**: report files changed, tests run, assumptions, and remaining work, plus the OpenCode session id. Check the diff and run the tests yourself (`git -C <worktree> diff`). Run `git -C <repo> worktree list` to confirm nothing was removed. Do not push or merge; the requester reviews first.

`node D/bin/opencode-subagent.mjs status --run <runDir>` re-reads the latest output of a run.

## Brief template

```text
[Task] <what to change or build, with file paths>
[Open points] <undecided requirements, or "none">
[Scope] Edit only inside this worktree. Do not commit or push. Do not remove worktrees.
[Memory] Real task: save only key decisions to agentmemory. Sandbox or test: do not save to memory.
[Fixed rules]
- If a judgment call is needed, stop. Do not use the question tool. End with a final answer that starts with "QUESTION:" followed by the question and 2-3 options (A/B/C), one per line.
- If a command or tool is denied or blocked, do not work around it. End with "BLOCKED:" and name the action and why it is needed.
- When finished, end with "DONE:" followed by files changed, what was done, tests run with results, assumptions, and remaining work.
```

## How headless OpenCode behaves (OpenCode 2.x, verified on v2.6.4)

- Binary: `~/.opencode/bin/opencode` by default, often not on a non-login shell PATH. The CLI resolves it.
- Runs go through the user's OpenCode background service, so their MCP servers, plugins, and model apply.
- The `question` tool is cancelled in a non-interactive run and the model is told to assume and continue. A headless run does not stop for judgment calls unless the brief tells it to.
- The base permission policy allows everything (only `.env` reads ask). An allowlist with `ask` as the fallback still leaves `execute` (Code Mode), `automation`, and `opencode_*` tools open, so the agent is default-deny.
- With an `ask` rule, headless runs reject the request unless `--auto` is passed. `--auto` approves everything not denied. Do not use it with this agent.
- Plugins can rewrite shell commands before the permission check (for example caveman-native), so each allowed command needs both the plain and the wrapped rule. `doctor` reports the detected wrapper. Override with `OPENCODE_SUBAGENT_WRAP_PREFIX`, or set it to `off`.
- `opencode_worktree_remove` is available in any linked git worktree and is not gated by permission rules. That is why the brief forbids removing worktrees.
- A subagent session may write to shared memory on its own. The brief's `[Memory]` line controls it.
- A YAML error in an agent file makes OpenCode skip the file silently. After editing, `doctor` must still print `"ok": true`.

## Boundaries

- One writer per checkout: never start in a directory where the user has an interactive OpenCode session open. The CLI always creates its own worktree.
- The shell allowlist still runs project code (`node`, `python3`, `npm run`, `make`) with the host user's authority. The rules prevent accidents; they are not a sandbox.
- Reading the user's OpenCode session history is only for when they ask.
