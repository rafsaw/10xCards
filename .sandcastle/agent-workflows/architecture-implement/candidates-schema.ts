import { z } from "zod/v4";
import { architectureCandidatesSchema } from "../architecture/candidates-schema";

// The candidates of the `improve-codebase-architecture-implement` variant: the
// base variant's fields, plus a verdict. The `file` job in
// agent-architecture-implement.yml checks them again, and labels a `ready`
// candidate's issue `agent:implement` only when it is also `strong` and has no
// ADR conflict.
export const VERDICTS = ["ready", "needs-human"] as const;

const candidate = architectureCandidatesSchema.shape.candidates.element.extend({
  verdict: z
    .enum(VERDICTS)
    .describe(
      "ready: the implementer can build it from the issue alone, in one PR, with no decision left for a human. needs-human: anything else.",
    ),
  verdict_reason: z
    .string()
    .min(1)
    .describe("Markdown. Why this verdict: for needs-human, the decision a human has to make."),
});

export const architectureImplementCandidatesSchema = z
  .strictObject({
    candidates: z
      .array(candidate)
      .describe("Strongest first. An empty list is a valid answer: nothing cleared the bar."),
  })
  .describe("The architecture candidates, each with a verdict.");
