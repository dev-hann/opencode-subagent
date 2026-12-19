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
});
