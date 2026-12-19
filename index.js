// v0.1 registers no gateway hooks or tools. The skill directory carries the CLI,
// the OpenCode agent template, and the tests. See skills/opencode-subagent/SKILL.md.
export default {
  id: "opencode-subagent",
  name: "OpenCode Subagent",
  description: "Run a headless OpenCode session as a scoped subagent of OpenClaw with a default-deny agent.",
  register() {},
};
