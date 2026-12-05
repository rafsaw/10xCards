import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { claudeAgent } from "../shared/common";

// The ratchet's fixing run: one oversized file, split until the rule passes.
//
// Its input is /tmp/ratchet-target.md, written by the workflow — the file it
// must fix, the threshold, and the backlog it came from. The agent does not
// choose the file: the workflow already excluded every file an open ratchet
// pull request covers, and letting the agent re-pick would undo that.
//
// The agent edits and commits, so the repo's pre-commit hook runs on its work.
// It does not push and it holds no GitHub token: the workflow steps after this
// one do, where you can read them.
await sandcastle.run({
  name: "ratchet-fix",
  agent: claudeAgent(),
  sandbox: noSandbox(),
  logging: { type: "stdout" },
  promptFile: path.join(import.meta.dirname, "fix-prompt.md"),
});
