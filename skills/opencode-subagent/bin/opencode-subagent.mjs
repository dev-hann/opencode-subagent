#!/usr/bin/env node
// opencode-subagent: run a coding task in a headless OpenCode session as a subagent of OpenClaw.
// Commands: doctor, install, start, status, continue, cleanup, agent-file.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AGENT_ID, detectShellWrapper, renderAgent } from "../lib/agent.mjs";
import { agentDiscovered, checkVersion, findOpenCode, runOpenCode } from "../lib/opencode.mjs";
import { summarize } from "../lib/parse.mjs";
import { createRunDir, latestNdjson, readMeta, slugify, stateDir, writeMeta } from "../lib/runs.mjs";

const EXIT = { done: 0, question: 10, blocked: 20, timeout: 21, unfinished: 2 };

function opts(options) {
  const config = {};
  for (const [key, type] of Object.entries(options)) config[key] = { type: type === Boolean ? "boolean" : "string" };
  return parseArgs({ args: process.argv.slice(3), options: config, allowPositionals: false }).values;
}
function emit(value, code) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
  return code;
}
function fail(error, code, extra = {}) { return emit({ ok: false, error, ...extra }, code); }
function cwdOrHome(cwd) { return cwd && existsSync(cwd) ? cwd : homedir(); }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// OpenCode picks up a new agent file asynchronously, so look again a few times before failing.
async function discoverWithRetry(bin, cwd, id, attempts = 8, delayMs = 500) {
  for (let i = 0; i < attempts; i += 1) {
    if (agentDiscovered(bin, cwd, id)) return true;
    if (i < attempts - 1) await sleep(delayMs);
  }
  return false;
}
function git(cwd, args) { return spawnSync("git", args, { cwd, encoding: "utf8", timeout: 60000 }); }

export function agentsDir(env = process.env) {
  if (env.OPENCODE_SUBAGENT_AGENTS_DIR) return env.OPENCODE_SUBAGENT_AGENTS_DIR;
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode", "agents");
}
export function agentFile(env = process.env) { return join(agentsDir(env), AGENT_ID + ".md"); }

export function doctor(env = process.env, cwd = process.cwd()) {
  const bin = findOpenCode(env);
  const version = bin ? checkVersion(bin) : { raw: null, ok: false };
  const here = cwdOrHome(cwd);
  const discovered = Boolean(bin && version.ok && agentDiscovered(bin, here, AGENT_ID));
  const wrapper = detectShellWrapper(env);
  return {
    ok: discovered,
    opencode: bin,
    version: version.raw,
    versionOk: version.ok,
    agent: discovered ? AGENT_ID : null,
    agentFile: agentFile(env),
    agentFileExists: existsSync(agentFile(env)),
    shellWrapper: wrapper ? { prefix: wrapper.prefix, source: wrapper.source } : null,
    stateDir: stateDir(env),
  };
}

function cmdDoctor() { const d = doctor(); return emit(d, d.ok ? 0 : 3); }

function cmdAgentFile() {
  process.stdout.write(renderAgent({ wrapper: detectShellWrapper() }));
  return 0;
}

async function cmdInstall(o) {
  const bin = findOpenCode();
  if (!bin) return fail("OpenCode binary not found (set OPENCODE_BIN)", 3);
  const target = agentFile();
  const content = renderAgent({ wrapper: detectShellWrapper() });
  const previous = existsSync(target) ? readFileSync(target, "utf8") : null;
  if (previous === content) return emit({ ok: true, target, changed: false }, 0);
  if (o["dry-run"]) return emit({ ok: true, target, changed: true, dryRun: true, previousExists: previous !== null }, 0);
  if (previous !== null && !o.force) return fail("agent file exists and differs; pass --force to overwrite", 2, { target });
  mkdirSync(dirname(target), { recursive: true });
  if (previous !== null) writeFileSync(target + ".bak", previous);
  writeFileSync(target, content);
  const discovered = await discoverWithRetry(bin, cwdOrHome(process.cwd()), AGENT_ID);
  if (!discovered) return fail("agent file written but OpenCode does not list it (check ~/.local/share/opencode/log/opencode.log for 'agent file skipped')", 5, { target, backup: previous !== null ? target + ".bak" : null });
  return emit({ ok: true, target, changed: true, backup: previous !== null ? target + ".bak" : null, discovered }, 0);
}

function exitFor(summary, result) {
  if (result && result.timedOut) return EXIT.timeout;
  if (result && result.code !== 0 && summary.eventCount === 0) return 1;
  if (summary.status in EXIT) return EXIT[summary.status];
  return summary.status === "empty" ? 1 : EXIT.unfinished;
}

async function runTurn({ bin, args, cwd, dir, file, errFile, timeoutMs, detach, meta }) {
  const outPath = join(dir, file);
  const errPath = join(dir, errFile);
  if (detach) {
    const child = spawn(bin, args, { cwd, detached: true, stdio: ["ignore", openSync(outPath, "a"), openSync(errPath, "a")] });
    child.unref();
    return { detached: true, pid: child.pid, outPath };
  }
  const result = await runOpenCode(bin, args, { cwd, outPath, errPath, timeoutMs });
  const summary = summarize(readFileSync(outPath, "utf8"));
  meta.sessionId = meta.sessionId || summary.sessionId;
  meta.turns.push({ file, status: summary.status, code: result.code, timedOut: result.timedOut, ms: result.ms, at: new Date().toISOString() });
  writeMeta(dir, meta);
  return { detached: false, result, summary, outPath };
}

async function cmdStart(o) {
  if (!o.repo || !o.branch || !o.brief) return fail("--repo, --branch, and --brief are required", 2);
  const repo = resolve(o.repo);
  const briefPath = resolve(o.brief);
  if (!existsSync(join(repo, ".git"))) return fail("--repo is not a git repository: " + repo, 2);
  if (!existsSync(briefPath)) return fail("--brief file not found: " + briefPath, 2);
  const d = doctor(process.env, repo);
  if (!d.ok) return fail("environment not ready; run doctor", 3, { doctor: d });
  const wtRoot = o["worktrees-dir"] ? resolve(o["worktrees-dir"]) : join(stateDir(), "worktrees", slugify(basename(repo)));
  const worktree = join(wtRoot, slugify(o.branch));
  let createdWorktree = false;
  if (!existsSync(worktree)) {
    const exists = git(repo, ["rev-parse", "--verify", "--quiet", "refs/heads/" + o.branch]).status === 0;
    const r = exists ? git(repo, ["worktree", "add", worktree, o.branch]) : git(repo, ["worktree", "add", worktree, "-b", o.branch, ...(o.base ? [o.base] : [])]);
    if (r.status !== 0) return fail("git worktree add failed: " + (r.stderr || "").trim(), 4);
    createdWorktree = true;
  }
  const title = o.title || ("subagent: " + o.branch);
  const brief = readFileSync(briefPath, "utf8");
  const { dir, meta } = createRunDir({ repo, branch: o.branch, worktree, title, briefPath });
  const timeoutMs = Number(o.timeout || 1800) * 1000;
  const args = ["run", "--agent", AGENT_ID, "--format", "json", "--title", title, brief];
  const turn = await runTurn({ bin: d.opencode, args, cwd: worktree, dir, file: "run.ndjson", errFile: "run.err", timeoutMs, detach: Boolean(o.detach), meta });
  const base = { runDir: dir, worktree, createdWorktree, title, sessionId: meta.sessionId, outPath: turn.outPath };
  if (turn.detached) return emit({ ok: true, ...base, pid: turn.pid, detached: true }, 0);
  return emit({ ok: turn.summary.status === "done", ...base, result: turn.result, summary: turn.summary }, exitFor(turn.summary, turn.result));
}

function cmdStatus(o) {
  const dir = resolve(String(o.run || ""));
  const file = latestNdjson(dir);
  if (!file) return fail("no run output in " + dir, 2);
  const summary = summarize(readFileSync(file, "utf8"));
  return emit({ ok: true, runDir: dir, file, meta: readMeta(dir), summary }, exitFor(summary, null));
}

async function cmdContinue(o) {
  const dir = resolve(String(o.run || ""));
  const meta = readMeta(dir);
  const last = latestNdjson(dir);
  const previous = last ? summarize(readFileSync(last, "utf8")) : { sessionId: null };
  const sessionId = meta.sessionId || previous.sessionId;
  if (!sessionId) return fail("no session id recorded in " + dir, 2);
  const message = o["message-file"] ? readFileSync(resolve(o["message-file"]), "utf8") : o.message;
  if (!message) return fail("pass --message or --message-file", 2);
  const d = doctor(process.env, meta.repo);
  if (!d.ok) return fail("environment not ready; run doctor", 3, { doctor: d });
  const file = "turn-" + (meta.turns.length + 1) + ".ndjson";
  const timeoutMs = Number(o.timeout || 1800) * 1000;
  const args = ["run", "--session", sessionId, "--agent", AGENT_ID, "--format", "json", message];
  const turn = await runTurn({ bin: d.opencode, args, cwd: meta.worktree, dir, file, errFile: file.replace(".ndjson", ".err"), timeoutMs, detach: Boolean(o.detach), meta });
  if (turn.detached) return emit({ ok: true, runDir: dir, file, pid: turn.pid, detached: true }, 0);
  return emit({ ok: turn.summary.status === "done", runDir: dir, file, sessionId, result: turn.result, summary: turn.summary }, exitFor(turn.summary, turn.result));
}

function cmdCleanup(o) {
  const dir = resolve(String(o.run || ""));
  const meta = readMeta(dir);
  const out = { ok: true, runDir: dir, actions: [] };
  if (o["delete-session"] && meta.sessionId) {
    const bin = findOpenCode();
    const r = bin ? spawnSync(bin, ["session", "delete", meta.sessionId], { cwd: meta.repo, encoding: "utf8", timeout: 60000 }) : { status: 1, stderr: "OpenCode binary not found" };
    out.actions.push({ deleteSession: meta.sessionId, ok: r.status === 0, error: r.status === 0 ? undefined : String(r.stderr || r.stdout || "").trim().slice(0, 300) });
  }
  if (o["remove-worktree"] && existsSync(meta.worktree)) {
    const r = git(meta.repo, ["worktree", "remove", "--force", meta.worktree]);
    out.actions.push({ removeWorktree: meta.worktree, ok: r.status === 0, error: r.status === 0 ? undefined : (r.stderr || "").trim() });
  }
  if (o["delete-branch"]) {
    const r = git(meta.repo, ["branch", "-D", meta.branch]);
    out.actions.push({ deleteBranch: meta.branch, ok: r.status === 0, error: r.status === 0 ? undefined : (r.stderr || "").trim() });
  }
  return emit(out, 0);
}

const OPTIONS = {
  install: { "dry-run": Boolean, force: Boolean },
  doctor: {},
  "agent-file": {},
  start: { repo: String, branch: String, title: String, brief: String, base: String, timeout: String, detach: Boolean, "worktrees-dir": String },
  status: { run: String },
  continue: { run: String, message: String, "message-file": String, timeout: String, detach: Boolean },
  cleanup: { run: String, "remove-worktree": Boolean, "delete-branch": Boolean, "delete-session": Boolean },
};

async function main() {
  const [command] = process.argv.slice(2);
  if (!command || !OPTIONS[command]) {
    process.stderr.write("usage: opencode-subagent <" + Object.keys(OPTIONS).join("|") + "> [options]\n");
    return 2;
  }
  const o = opts(OPTIONS[command]);
  try {
    switch (command) {
      case "doctor": return cmdDoctor();
      case "agent-file": return cmdAgentFile();
      case "install": return await cmdInstall(o);
      case "start": return await cmdStart(o);
      case "status": return cmdStatus(o);
      case "continue": return await cmdContinue(o);
      case "cleanup": return cmdCleanup(o);
    }
  } catch (error) { return fail(String(error && error.stack || error), 1); }
  return 2;
}

process.exitCode = await main();
