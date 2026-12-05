import { z } from "zod/v4";

// The candidates the architecture scan hands back. The `file` job in
// agent-architecture.yml checks them again, drops every one weaker than the
// config's `minStrength`, and opens one `arch-candidate` issue per survivor.
export const STRENGTHS = ["strong", "worth-exploring", "speculative"] as const;

export const architectureCandidatesSchema = z
  .strictObject({
    candidates: z
      .array(
        z.strictObject({
          title: z
            .string()
            .min(1)
            .max(100)
            .describe("The issue title: the deepening, in GLOSSARY.md and codebase-design terms. No prefix."),
          strength: z
            .enum(STRENGTHS)
            .describe("The skill's recommendation strength: Strong, Worth exploring or Speculative."),
          files: z.array(z.string().min(1)).min(1).describe("The files and modules involved, as repo paths."),
          problem: z.string().min(1).describe("Markdown. Why the current architecture causes friction, with evidence."),
          solution: z.string().min(1).describe("Markdown. In plain English, what would change. No interface design."),
          benefits: z
            .string()
            .min(1)
            .describe("Markdown. In terms of locality and leverage, and how the tests would improve."),
          adr_conflict: z
            .string()
            .optional()
            .describe("Only when it contradicts an ADR in docs/adr/: which one, and why it is worth reopening."),
          nearest_existing: z
            .strictObject({
              number: z.number().int(),
              why_different: z.string().min(1),
            })
            .optional()
            .describe("The closest existing arch-candidate issue, open or closed, and why this is not the same thing."),
        }),
      )
      .describe("Strongest first. An empty list is a valid answer: nothing cleared the bar."),
  })
  .describe("The architecture candidates.");
