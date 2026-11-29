#!/usr/bin/env node
//
// Pre-commit size gate: fails when a staged source file is too large for an
// agent to hold comfortably in context.
//
// Size is approximated as bytes / 4 — a rough but stable proxy for tokens that
// needs no tokenizer dependency. The number is deliberately cheap, not exact;
// it only has to separate "a file you can read in one go" from "a file nobody
// reads in one go".
//
// Run from lint-staged, which appends the staged paths:
//
//   node scripts/check-file-tokens.mjs src/components/review/ReviewSession.tsx
//
// Env:
//   MAX_FILE_TOKENS=5000   threshold, in approximate tokens
//   SKIP_FILE_SIZE_CHECK=1 bypass (use for a deliberate, reviewed exception)
//
// Exit 0 = every file is under the threshold. Exit 1 = at least one is over.

import { statSync } from "node:fs";
import { relative } from "node:path";

const BYTES_PER_TOKEN = 4;
const DEFAULT_MAX_TOKENS = 5000;

if (process.env.SKIP_FILE_SIZE_CHECK === "1") {
  process.exit(0);
}

const maxTokens = Number(process.env.MAX_FILE_TOKENS ?? DEFAULT_MAX_TOKENS);
if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
  console.error(`check-file-tokens: MAX_FILE_TOKENS must be a positive number, got ${process.env.MAX_FILE_TOKENS}`);
  process.exit(2);
}

const files = process.argv.slice(2);
const oversized = [];

for (const file of files) {
  let bytes;
  try {
    const stats = statSync(file);
    if (!stats.isFile()) continue;
    bytes = stats.size;
  } catch {
    // Deleted or renamed between staging and this run — nothing to measure.
    continue;
  }
  const tokens = Math.ceil(bytes / BYTES_PER_TOKEN);
  if (tokens > maxTokens) {
    oversized.push({ file: relative(process.cwd(), file) || file, tokens });
  }
}

if (oversized.length === 0) {
  process.exit(0);
}

const lines = [
  "",
  `✖ File size gate: ${oversized.length} staged file(s) exceed ~${maxTokens} tokens (bytes / ${BYTES_PER_TOKEN}).`,
  "",
];

for (const { file, tokens } of oversized) {
  lines.push(`  ${file} — ~${tokens} tokens (${Math.round((tokens / maxTokens) * 100)}% of budget)`);
}

lines.push(
  "",
  "A file this long no longer fits in one reading. Split it before committing:",
  "",
  "  1. Read the file and name the distinct responsibilities in it. If you cannot",
  "     name them, that is the finding — the file has no seam yet and needs one.",
  "  2. Cut along a seam, not at a line count. Good seams:",
  "     - a React component → its presentational subcomponents, each in its own file",
  "     - a component → a hook holding its state machine (`use<Thing>.ts`)",
  "     - a route handler → request parsing / domain logic / response shaping",
  "     - pure helpers (formatting, mapping, validation) → a sibling module",
  "     - a test file → one file per behaviour group, sharing a `*.fixtures.ts`",
  "  3. Keep the public surface unchanged. The original file may re-export, so no",
  "     caller has to move. See BACKWARD_COMPATIBILITY.md before changing one.",
  "  4. For a module under src/modules/, the split goes in a private subfolder and",
  "     stays behind the module's root entry point — see src/modules/README.md,",
  "     then run `npm run lint:boundaries`.",
  "  5. Re-run the relevant tests; the split should be behaviour-preserving.",
  "",
  "Do NOT split by moving arbitrary line ranges into `part2.ts`. If the file is",
  "genuinely irreducible (a generated file, a data table, a long snapshot),",
  "commit once with SKIP_FILE_SIZE_CHECK=1 and say why in the commit message.",
  "",
);

console.error(lines.join("\n"));
process.exit(1);
