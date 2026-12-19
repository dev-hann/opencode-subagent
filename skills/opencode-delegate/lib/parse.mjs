// Parse OpenCode `run --format json` output: one JSON event per line.
// Baseline contract: session id, text parts, status by marker at a line start.
// Status values: "question" | "blocked" | "done" | "running" | "empty".
export function parseEvents(text) {
  const events = [];
  let invalid = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!trimmed.startsWith("{")) { invalid += 1; continue; }
    try { events.push(JSON.parse(trimmed)); } catch { invalid += 1; }
  }
  return { events, invalid };
}

export function summarize(text) {
  const { events, invalid } = parseEvents(text);
  const texts = [];
  let sessionId = null;
  for (const e of events) {
    if (!sessionId && e && typeof e.sessionID === "string") sessionId = e.sessionID;
    if (e && e.type === "text" && e.part && typeof e.part.text === "string") texts.push(e.part.text);
  }
  const finalText = texts.length ? texts[texts.length - 1] : "";
  let status = "empty";
  if (events.length) {
    const m = finalText.match(/(?:^|\n)[ \t]*(QUESTION|BLOCKED|DONE):/);
    status = m ? m[1].toLowerCase() : "running";
  }
  return { sessionId, status, finalText, texts, tools: [], errors: [], invalidLines: invalid, eventCount: events.length };
}
