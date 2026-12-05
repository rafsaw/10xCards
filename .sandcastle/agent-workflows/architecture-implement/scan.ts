import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import { claudeAgent, required, writeJson } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import { runWithExtraction } from "../shared/run-with-extraction";
import { architectureImplementCandidatesSchema } from "./candidates-schema";

// The agent reads the codebase and the existing candidates, and hands back new
// ones, each with a verdict. It writes nothing: the workflow's `file` job opens
// the issues and labels the ready ones.
const result = await runWithExtraction({
  name: "architecture-implement",
  agent: claudeAgent(),
  sandbox: noSandbox(),
  logging: { type: "stdout" },
  promptFile: path.join(import.meta.dirname, "prompt.md"),
  promptArgs: {
    MIN_STRENGTH: required("MIN_STRENGTH"),
    MAX_NEW: required("MAX_NEW"),
  },
  output: sandcastle.Output.object({ tag: "candidates", schema: architectureImplementCandidatesSchema }),
  extractionPrompt: extractionPrompt("candidates", architectureImplementCandidatesSchema),
});

writeJson("candidates.json", result.output);
