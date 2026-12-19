// Locate OpenCode and run it.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function findOpenCode(env = process.env) {
  const candidates = [env.OPENCODE_BIN, join(homedir(), ".opencode", "bin", "opencode"), "/usr/local/bin/opencode"].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  const which = spawnSync("which", ["opencode"], { encoding: "utf8" });
  const p = which.stdout && which.stdout.trim();
  return p && existsSync(p) ? p : null;
}

// OpenCode 2.x is required: the permission schema and Markdown agent files differ in 1.x.
export function checkVersion(bin) {
  const r = spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 20000 });
  const m = (r.stdout || "").match(/v?([0-9]+)[.]([0-9]+)[.]([0-9]+)/);
  return m ? { raw: m[0], major: Number(m[1]), ok: Number(m[1]) >= 2 } : { raw: null, major: null, ok: false };
}

export function listAgents(bin, cwd) {
  const r = spawnSync(bin, ["debug", "agents"], { cwd, encoding: "utf8", timeout: 30000 });
  try {
    const arr = JSON.parse(r.stdout);
    return Array.isArray(arr) ? arr.map((a) => a && a.id).filter(Boolean) : [];
  } catch { return []; }
}

export function agentDiscovered(bin, cwd, id) {
  return listAgents(bin, cwd).includes(id);
}

// Runs OpenCode with stdout and stderr appended to files. Resolves when the process exits.
export function runOpenCode(bin, args, { cwd, outPath, errPath, timeoutMs }) {
  return new Promise((resolve) => {
    const out = openSync(outPath, "a");
    const err = openSync(errPath, "a");
    const startedAt = Date.now();
    const child = spawn(bin, args, { cwd, stdio: ["ignore", out, err] });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: -1, signal: null, timedOut, error: String(error), ms: Date.now() - startedAt }); });
    child.on("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut, error: null, ms: Date.now() - startedAt }); });
  });
}
