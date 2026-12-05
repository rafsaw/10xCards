#!/usr/bin/env node
//
// The file size gate: fails when a source file is too large for an agent to
// hold comfortably in context.
//
// Size is approximated as bytes / 4 — a rough but stable proxy for tokens that
// needs no tokenizer dependency. The number is deliberately cheap, not exact;
// it only has to separate "a file you can read in one go" from "a file nobody
// reads in one go".
//
// TWO WAYS IN
//
//   1. On named files, from lint-staged, which appends the staged paths:
//
//        node scripts/check-file-tokens.mjs src/components/review/ReviewSession.tsx
//
//      This sees only what is in the commit, so the rest of the repo can break
//      the rule forever. That is what mode 2 exists for.
//
//   2. On the whole repository, with --all:
//
//        npm run lint:all            # every tracked source file, human output
//        npm run lint:all -- --json  # the same, as JSON, for the ratchet
//
//      --all enumerates tracked files through `git ls-files`, so an ignored or
//      untracked file is never measured, and the extension list matches
//      lint-staged's: .ts, .tsx, .astro, .css.
//
//      `npm run lint:strict` is this same whole-repo check under the name CI
//      uses for it. It is not wired into .github/workflows/ci.yml yet: the
//      ratchet task (.github/workflows/agent-ratchet.yml) works the backlog
//      down one file per pull request, and the run that finds no failures left
//      is the one that opens the pull request adding the CI step. Until then
//      `lint:all` is allowed to be red.
//
// Env:
//   MAX_FILE_TOKENS=5000   threshold override, in approximate tokens. The
//                          default comes from ratchet.config.json, so the
//                          hook, `lint:all` and CI cannot disagree about it.
//   SKIP_FILE_SIZE_CHECK=1 bypass (use for a deliberate, reviewed exception)
//
// Exit 0 = every file is under the threshold. Exit 1 = at least one is over.
// Exit 2 = the gate itself is misconfigured.

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BYTES_PER_TOKEN = 4;
const FALLBACK_MAX_TOKENS = 5000;

// Resolved from this file, not from cwd: the hook and the npm scripts run from
// the repo root, but a direct `node ./scripts/...` from elsewhere should not
// silently fall back to a different threshold.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = join(REPO_ROOT, "ratchet.config.json");

// The extensions lint-staged hands this script. --all has to match them, or the
// hook and the whole-repo run would enforce the rule over different file sets
// and the ratchet could never finish.
const EXTENSIONS = [".ts", ".tsx", ".astro", ".css"];

if (process.env.SKIP_FILE_SIZE_CHECK === "1") {
  process.exit(0);
}

const args = process.argv.slice(2);
const allMode = args.includes("--all");
const jsonMode = args.includes("--json");
const paths = args.filter((arg) => !arg.startsWith("--"));

if (jsonMode && !allMode) {
  console.error("check-file-tokens: --json only makes sense with --all.");
  process.exit(2);
}
if (allMode && paths.length > 0) {
  console.error(`check-file-tokens: --all takes no paths, got ${paths.length}.`);
  process.exit(2);
}

const maxTokens = readMaxTokens();
const files = allMode ? trackedSourceFiles() : paths;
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

// Largest first: the ratchet takes the first entry, so it works the worst file
// down first and the backlog's tail is the cheap part.
oversized.sort((a, b) => b.tokens - a.tokens);

if (jsonMode) {
  // The ratchet run's input. Printed on stdout whether or not there are
  // failures, because "no failures left" is the signal that promotes the rule.
  console.log(
    JSON.stringify(
      {
        maxTokens,
        scanned: files.length,
        failures: oversized.map(({ file, tokens }) => ({ file, tokens })),
      },
      null,
      2,
    ),
  );
  process.exit(oversized.length === 0 ? 0 : 1);
}

if (oversized.length === 0) {
  if (allMode) {
    console.log(`✔ File size gate: all ${files.length} tracked source file(s) are under ~${maxTokens} tokens.`);
  }
  process.exit(0);
}

const scope = allMode ? "tracked" : "staged";
const lines = [
  "",
  `✖ File size gate: ${oversized.length} ${scope} file(s) exceed ~${maxTokens} tokens (bytes / ${BYTES_PER_TOKEN}).`,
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

// The threshold, from the environment when overridden and otherwise from
// ratchet.config.json. A missing or malformed config is not a reason to let an
// oversized file through, so it warns and falls back rather than exiting 2 —
// but a bad MAX_FILE_TOKENS is the caller's own mistake and does exit 2.
/** @returns {number} */
function readMaxTokens() {
  const override = process.env.MAX_FILE_TOKENS;
  if (override !== undefined && override !== "") {
    const parsed = Number(override);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      console.error(`check-file-tokens: MAX_FILE_TOKENS must be a positive number, got ${override}`);
      process.exit(2);
    }
    return parsed;
  }

  /** @type {unknown} */
  let config;
  try {
    config = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`check-file-tokens: could not read ${CONFIG_PATH} (${reason}).`);
    console.error(`check-file-tokens: falling back to ${FALLBACK_MAX_TOKENS} tokens.`);
    return FALLBACK_MAX_TOKENS;
  }

  const configured =
    typeof config === "object" && config !== null && "maxFileTokens" in config ? config.maxFileTokens : undefined;

  if (typeof configured !== "number" || !Number.isFinite(configured) || configured <= 0) {
    console.error(
      `check-file-tokens: ratchet.config.json maxFileTokens must be a positive number, got ${String(configured)}.`,
    );
    console.error(`check-file-tokens: falling back to ${FALLBACK_MAX_TOKENS} tokens.`);
    return FALLBACK_MAX_TOKENS;
  }
  return configured;
}

// Every tracked source file, from git rather than a directory walk: that is
// what makes node_modules, dist and .astro impossible to measure by accident,
// and it is the same set the hook would eventually see one commit at a time.
function trackedSourceFiles() {
  let stdout;
  try {
    stdout = execFileSync("git", ["-C", REPO_ROOT, "ls-files", "-z", "--", ...EXTENSIONS.map((ext) => `*${ext}`)], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`check-file-tokens: --all needs a git repository at ${REPO_ROOT} (${reason}).`);
    process.exit(2);
  }
  return stdout
    .split("\0")
    .filter((line) => line !== "")
    .map((line) => join(REPO_ROOT, line));
}
