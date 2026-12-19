// Run state: one directory per delegated run under the state dir.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function stateDir(env = process.env) {
  if (env.OPENCODE_DELEGATE_STATE_DIR) return env.OPENCODE_DELEGATE_STATE_DIR;
  const base = env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(base, "opencode-delegate");
}

export function slugify(value) {
  const s = String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s || "run").slice(0, 48);
}

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/[.][0-9]+Z$/, "Z");
}

export function createRunDir({ repo, branch, worktree, title, briefPath }, env = process.env) {
  const dir = join(stateDir(env), "runs", stamp() + "-" + slugify(branch));
  mkdirSync(dir, { recursive: true });
  const meta = { version: 1, repo, branch, worktree, title, briefPath, sessionId: null, startedAt: new Date().toISOString(), turns: [] };
  writeMeta(dir, meta);
  return { dir, meta };
}

export function readMeta(dir) { return JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")); }
export function writeMeta(dir, meta) { writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2) + "\n"); }
export function listNdjson(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".ndjson")).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}
export function latestNdjson(dir) {
  const files = listNdjson(dir);
  return files.length ? join(dir, files[files.length - 1]) : null;
}
