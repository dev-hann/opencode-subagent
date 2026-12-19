// Parse OpenCode `run --format json` output: one JSON event per line.
// Status values: "question" | "blocked" | "done" | "running" | "empty".
// Malformed input never throws: blank lines are skipped without counting,
// `invalidLines` counts only non-empty lines that fail to parse, and events
// with a missing or non-object `part` are skipped rather than summarized.

const DETAIL_MAX = 160;

export function parseEvents(text) {
  const events = [];
  let invalid = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue; // blank or whitespace-only: skip, not invalid
    if (!trimmed.startsWith("{")) { invalid += 1; continue; }
    try { events.push(JSON.parse(trimmed)); } catch { invalid += 1; }
  }
  return { events, invalid };
}

// One-line summary of a tool call input, capped at DETAIL_MAX characters.
function toolDetail(tool, input) {
  let detail;
  if (input != null && typeof input === "object") {
    if (tool === "shell" && typeof input.command === "string") detail = input.command;
    else if (tool === "execute" && typeof input.code === "string") detail = input.code.replace(/\r\n|\r|\n/g, " ");
    else if ((tool === "read" || tool === "edit" || tool === "write") && (typeof input.path === "string" || typeof input.filePath === "string")) {
      detail = typeof input.path === "string" ? input.path : input.filePath;
    }
  }
  if (typeof detail !== "string") {
    // Compact JSON fallback for every other tool (or missing known fields).
    try { detail = JSON.stringify(input); } catch { detail = String(input); }
    if (typeof detail !== "string") detail = "";
  }
  return detail.length > DETAIL_MAX ? detail.slice(0, DETAIL_MAX) : detail;
}

// Message of a top-level error event: `error.message`, else compact JSON.
function errorMessage(error) {
  if (error == null) return "";
  if (typeof error === "string") return error;
  if (typeof error.message === "string") return error.message;
  try { const json = JSON.stringify(error); if (typeof json === "string") return json; } catch {}
  return String(error);
}

export function summarize(text) {
  const { events, invalid } = parseEvents(text);
  const texts = [];
  const tools = [];
  const errors = [];
  let sessionId = null;
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    if (!sessionId && typeof e.sessionID === "string") sessionId = e.sessionID;
    if (e.type === "text" && e.part && typeof e.part.text === "string") {
      texts.push(e.part.text);
    } else if (e.type === "tool_use" && e.part && typeof e.part === "object") {
      const part = e.part;
      const state = part.state && typeof part.state === "object" ? part.state : {};
      const error = typeof state.error === "string" ? state.error : "";
      tools.push({ tool: part.tool, status: state.status, detail: toolDetail(part.tool, state.input), error });
      if (error) errors.push(error);
    } else if (e.type === "error") {
      const message = errorMessage(e.error);
      if (message) errors.push(message);
    }
  }
  const finalText = texts.length ? texts[texts.length - 1] : "";
  let status = "empty";
  if (events.length) {
    const m = finalText.match(/(?:^|\n)[ \t]*(QUESTION|BLOCKED|DONE):/);
    if (m) status = m[1].toLowerCase();
    else if (errors.length) status = "blocked";
    else status = "running";
  }
  return { sessionId, status, finalText, texts, tools, errors, invalidLines: invalid, eventCount: events.length };
}
