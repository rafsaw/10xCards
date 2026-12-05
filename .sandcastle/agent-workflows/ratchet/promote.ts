import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { claudeAgent } from "../shared/common";

// The ratchet's last run: the backlog is empty, so the rule becomes a gate.
//
// This is the end of the migration, not a step in it. It wires
// `npm run lint:strict` into .github/workflows/ci.yml and corrects the prose
// that says the rule is pre-commit-only. After its pull request merges, this
// workflow has nothing left to do and should be deleted — the prompt says so,
// because the pull request is where a human decides that.
await sandcastle.run({
  name: "ratchet-promote",
  agent: claudeAgent(),
  sandbox: noSandbox(),
  logging: { type: "stdout" },
  promptFile: path.join(import.meta.dirname, "promote-prompt.md"),
});
