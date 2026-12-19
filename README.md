# OpenCode Subagent (OpenClaw plugin)

[한국어](README.ko.md)

An OpenClaw plugin that lets the agent run a headless OpenCode session as a scoped subagent.

- **Default-deny agent:** the OpenCode run can only read and edit inside the project, run the allowlisted test and git commands, and use the MCP servers you list. Everything else is denied.
- **Worktree isolation:** every run gets its own git branch worktree.
- **Stop and ask:** a run comes back as `QUESTION:`, `BLOCKED:`, or `DONE:`. OpenClaw relays the question as options and continues the same session with the answer.

> Status: v0.1, experimental. Verified on OpenCode v2.6.4 and OpenClaw 2026.12.15.

## What is in the package

| Piece | Location |
|---|---|
| Skill (procedure and brief template) | `skills/opencode-subagent/SKILL.md` |
| CLI | `skills/opencode-subagent/bin/opencode-subagent.mjs` |
| OpenCode agent source | `skills/opencode-subagent/lib/agent.mjs` (rendered by `install`) |
| Run output parser | `skills/opencode-subagent/lib/parse.mjs` |
| Tests | `skills/opencode-subagent/test/` |

## Install and use

```bash
openclaw plugins install @dev-hann/opencode-subagent
node ~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs doctor
node ~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs install
```

`install` writes `~/.config/opencode/agents/openclaw-subagent.md`. OpenCode reads agents only from that directory, so the installed file is the one that runs, and this plugin is its source.

Commands: `doctor`, `install`, `start`, `status`, `continue`, `cleanup`, `agent-file`. Exit codes: 0 done, 10 question, 20 blocked, 21 timeout, 2 not finished.

A run, end to end:

```bash
CLI=~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs
node $CLI start --repo ~/src/app --branch fix/empty-title --title "Fix empty title" --brief brief.md
node $CLI continue --run <runDir> --message "A"
node $CLI cleanup --run <runDir> --remove-worktree --delete-branch --delete-session
```

The skill in the package carries the brief template and the full procedure. OpenClaw runs `start` and `continue` as background commands; the process exit wakes the conversation with the parsed result.

## Develop

```bash
npm test   # node --test
```

No dependencies. Node 20 or newer. Requires OpenCode 2.x.

## How it differs from the bundled `coding-agent` skill

OpenClaw ships a `coding-agent` skill. It covers launching Codex, Claude Code, or OpenCode as background workers, and for OpenCode it runs `opencode run` with the default agent.

| | Bundled `coding-agent` | `opencode-subagent` |
|---|---|---|
| Permissions | OpenCode default policy (everything allowed) | A dedicated agent that denies by default and allows an allowlist only |
| Result | The worker sends a message itself with `openclaw message send` | `QUESTION:` / `BLOCKED:` / `DONE:` are parsed and returned as an exit code and JSON |
| Records | None | Logs, a session export, and a cleanup command per run |

Use the bundled skill when you want to drive the worker yourself and watch it. Use this plugin when a task should be handed off with a bounded permission scope.

## Limits

- Commands in the shell allowlist (`node`, `python3`, `npm run`, `make`) run project code with the host user's authority. The rules prevent accidents; they are not a sandbox.
- `opencode_worktree_remove` stays available inside a worktree and is not gated by permission rules. The brief forbids removing worktrees and the procedure checks afterwards.
- There are no native tools or gateway hooks yet. Runs go through OpenClaw's background `exec`.

## License

MIT
