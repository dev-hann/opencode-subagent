import { test } from "node:test";
import assert from "node:assert/strict";
import { renderAgent, detectShellWrapper } from "../lib/agent.mjs";

test("the agent is default-deny and has an empty body", () => {
  const text = renderAgent();
  const lines = text.split("\n");
  assert.equal(lines[0], "---");
  assert.equal(lines[lines.length - 1], "");
  assert.equal(lines[lines.length - 2], "---");
  assert.match(text, /- action: "\*"\n    resource: "\*"\n    effect: deny/);
  assert.match(text, /mode: primary/);
});

test("every action and resource value is quoted", () => {
  for (const line of renderAgent({ wrapper: { prefix: "'/x/node' '/x/caveman' shrink -- " } }).split("\n")) {
    if (line.includes("- action:")) assert.match(line, /- action: "[^"]+"$/);
    if (line.includes("resource:")) assert.match(line, /resource: "[^"]+"$/);
  }
});

test("wrapper rules are added only when a wrapper is detected", () => {
  assert.doesNotMatch(renderAgent(), /shrink --/);
  assert.match(renderAgent({ wrapper: { prefix: "'/x/node' '/x/caveman' shrink -- " } }), /shrink -- npm test\*/);
});

test("no wrapper is detected in a missing plugins directory", () => {
  assert.equal(detectShellWrapper({}, "/nonexistent-opencode-plugins-dir"), null);
});
