#!/usr/bin/env node
// Writes the running local Supabase stack's URL and keys into the repo's env
// files, so `npm run dev`, the Vitest integration suite and the Playwright
// suite all point at the same local database.
//
// Source of truth is `supabase status -o env` on the stack that is up right
// now — not a hardcoded key. The local keys are shared defaults and stable in
// practice, but reading them back is what makes this correct after a CLI
// upgrade changes them.
//
// Only the three SUPABASE_* lines are touched. Every other line in the file
// (OPENROUTER_API_KEY, Sentry DSNs, your own notes) survives untouched, so
// running this against an existing .env is safe.
//
// Usage: npx tsx scripts/local-supabase-env.ts [file...]  (default: .env .dev.vars)
// or just: npm run db:env

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const TARGETS = process.argv.slice(2);
const files = TARGETS.length > 0 ? TARGETS : [".env", ".dev.vars"];

function readStatus(): string {
  try {
    return execFileSync("npx", ["--no-install", "supabase", "status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = error instanceof Error && "stderr" in error && typeof error.stderr === "string" ? error.stderr : "";
    throw new Error(
      `Could not read the local Supabase status. Is the stack up? Run \`npx supabase start\` first.\n${stderr}`.trim(),
    );
  }
}

/** `supabase status -o env` prints KEY="value" lines, plus some chatter. */
function parseStatus(raw: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

/** Replace each key's line in place, or append it when the file lacks it. */
function applyVars(contents: string, vars: Record<string, string>): string {
  let out = contents;
  for (const [key, value] of Object.entries(vars)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, "m");
    out = pattern.test(out) ? out.replace(pattern, line) : `${out.replace(/\n*$/, "")}\n${line}\n`;
  }
  return out.endsWith("\n") ? out : `${out}\n`;
}

const status = parseStatus(readStatus());
const missing = ["API_URL", "ANON_KEY", "SERVICE_ROLE_KEY"].filter((key) => !status[key]);
if (missing.length > 0) {
  throw new Error(`\`supabase status -o env\` did not report ${missing.join(", ")}. Is the stack healthy?`);
}

const vars = {
  SUPABASE_URL: status.API_URL,
  // The app only ever gets the anon key; the service_role key stays in the test
  // processes (see test/setup.integration.ts) and is NOT in astro.config.mjs.
  SUPABASE_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
};

for (const file of files) {
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  writeFileSync(file, applyVars(before, vars), "utf8");
  console.log(`${existsSync(file) ? "updated" : "wrote"} ${file} -> ${vars.SUPABASE_URL}`);
}
