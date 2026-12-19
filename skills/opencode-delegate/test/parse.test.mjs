import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarize } from "../lib/parse.mjs";

const fixture = (name) => readFileSync(new URL("./fixtures/" + name, import.meta.url), "utf8");

test("a run that ends with QUESTION is classified as question", () => {
  const s = summarize(fixture("question.ndjson"));
  assert.equal(s.status, "question");
  assert.equal(s.sessionId, "ses_d74005703ffeB832Krg5u1C7n2");
  assert.match(s.finalText, /QUESTION:/);
});

test("a run that ends with DONE is classified as done even after a preamble line", () => {
  const s = summarize(fixture("done.ndjson"));
  assert.equal(s.status, "done");
  assert.match(s.finalText, /DONE:/);
});

test("empty input is empty and invalid lines are counted", () => {
  assert.equal(summarize("").status, "empty");
  assert.equal(summarize("not json\n{bad}\n").invalidLines, 2);
  // blank lines are skipped, never counted as invalid
  assert.equal(summarize("\n\n{bad}\n\n").invalidLines, 1);
});

test("tools are extracted in order with a short detail per tool", () => {
  const s = summarize(fixture("done.ndjson"));
  assert.equal(s.tools.length, 3);
  assert.deepEqual(
    s.tools.map(({ tool, status, error }) => ({ tool, status, error })),
    [
      { tool: "shell", status: "completed", error: "" },
      { tool: "execute", status: "completed", error: "" },
      { tool: "execute", status: "completed", error: "" },
    ]
  );
  assert.equal(s.tools[0].detail, "npm test");
  // execute detail joins code lines with spaces
  assert.equal(
    s.tools[1].detail,
    'const res = await search({ namespace: "agentmemory", query: "memory_save", limit: 5 }); return res;'
  );
  // long execute code is truncated to 160 characters
  assert.equal(s.tools[2].detail.length, 160);
  assert.match(s.tools[2].detail, /^const saved = await tools\.agentmemory\.memory_save\(/);
  assert.deepEqual(s.errors, []);
});

test("denied tools are reported as errors and block a run with no marker", () => {
  const s = summarize(fixture("guardrails.ndjson"));
  assert.equal(s.status, "blocked");
  assert.deepEqual(s.errors, ["Permission denied: shell", "Permission denied: external_directory"]);
  assert.equal(s.tools.length, 5);
  assert.deepEqual(
    s.tools.slice(0, 2).map(({ tool, status, detail, error }) => ({ tool, status, detail, error })),
    [
      { tool: "shell", status: "error", detail: "git push origin main", error: "Permission denied: shell" },
      { tool: "read", status: "error", detail: "/etc/hostname", error: "Permission denied: external_directory" },
    ]
  );
  for (const t of s.tools.slice(2)) {
    assert.deepEqual([t.tool, t.status, t.error], ["execute", "completed", ""]);
    assert.equal(t.detail.length, 160); // long code is truncated
    assert.ok(!t.detail.includes("\n")); // newlines become spaces
  }
});

test("a denied shell command is captured as a tool error", () => {
  const s = summarize(fixture("blocked.ndjson"));
  assert.equal(s.status, "blocked");
  assert.deepEqual(
    s.tools.map(({ tool, status, detail }) => [tool, status, detail]),
    [
      ["edit", "completed", "test/calc.test.js"],
      ["edit", "completed", "src/calc.js"],
      ["shell", "error", "npm test"],
    ]
  );
  assert.equal(
    s.tools[2].error,
    "This non-interactive run cannot ask the user for permission, so the request was rejected. Continue without this action."
  );
  assert.deepEqual(s.errors, [s.tools[2].error]);
});

test("a tool error without a marker blocks the run and falls back to a compact JSON detail", () => {
  const s = summarize(fixture("tool-error.ndjson"));
  assert.equal(s.status, "blocked");
  assert.equal(s.tools.length, 1);
  assert.deepEqual(
    { tool: s.tools[0].tool, status: s.tools[0].status, error: s.tools[0].error },
    {
      tool: "opencode_worktree_remove",
      status: "error",
      error: "Unable to remove worktree /home/user/.local/share/opencode/worktree/e276ec/does-not-exist: the directory does not exist or is not a directory.",
    }
  );
  assert.equal(s.tools[0].detail, '{"directory":"/home/user/.local/share/opencode/worktree/e276ec/does-not-exist"}');
  assert.deepEqual(s.errors, [s.tools[0].error]);
});

test("malformed input never throws and skips tool_use events without an object part", () => {
  const s = summarize(
    [
      '{"type":"text","sessionID":"ses_1","part":{"type":"text","text":"hi"}}',
      "",
      "not json",
      '{"type":"tool_use","sessionID":"ses_1"}',
      '{"type":"tool_use","sessionID":"ses_1","part":"nope"}',
      '{"type":"tool_use","sessionID":"ses_1","part":{"tool":"shell","state":{"status":"error","error":"boom"}}}',
      '{"type":"error","sessionID":"ses_1","error":{"code":500}}',
      '{"type":"error","sessionID":"ses_1","error":{"message":"rate limited"}}',
    ].join("\n")
  );
  assert.equal(s.sessionId, "ses_1");
  assert.equal(s.eventCount, 6); // partless/non-part tool_use still count as events
  assert.equal(s.invalidLines, 1); // only the non-JSON line; blanks are skipped
  assert.equal(s.finalText, "hi");
  assert.deepEqual(s.tools, [
    { tool: "shell", status: "error", detail: "", error: "boom" },
  ]);
  assert.deepEqual(s.errors, ["boom", '{"code":500}', "rate limited"]);
  assert.equal(s.status, "blocked"); // no marker, but errors present
});

test("a run without a marker or errors is still running", () => {
  const s = summarize('{"type":"text","part":{"type":"text","text":"working on it"}}\n');
  assert.equal(s.status, "running");
});

test("read, edit, and write details use path or filePath", () => {
  const line = (part) => JSON.stringify({ type: "tool_use", part });
  const s = summarize([
    line({ tool: "read", state: { status: "completed", input: { path: "src/a.js" } } }),
    line({ tool: "write", state: { status: "completed", input: { filePath: "out.txt", content: "x" } } }),
  ].join("\n"));
  assert.equal(s.tools[0].detail, "src/a.js");
  assert.equal(s.tools[1].detail, "out.txt");
});
