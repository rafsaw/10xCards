import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * The sources the /dashboard guard tests read as text, shared by
 * dashboard-paper.test.ts (the Paper migration's acceptance criteria) and
 * dashboard-frontmatter.test.ts (the frontmatter stays a thin caller).
 */

export const DASHBOARD_DIR = fileURLToPath(new URL(".", import.meta.url));
export const SRC_DIR = fileURLToPath(new URL("../..", import.meta.url));

export const page = readFileSync(join(SRC_DIR, "pages", "dashboard.astro"), "utf8");
export const lead = readFileSync(join(DASHBOARD_DIR, "DashboardLead.astro"), "utf8");
export const note = readFileSync(join(DASHBOARD_DIR, "DashboardNote.astro"), "utf8");

/**
 * The markup half of an .astro file — everything after the closing `---` of the
 * frontmatter. The heading-level assertions in dashboard-paper.test.ts must read this
 * and not the whole file: both components document their own heading levels in prose,
 * and a negative
 * assertion over the raw source would match the comment rather than the template.
 */
const template = (source: string): string => source.split(/^---$/m)[2] ?? "";
export const leadTemplate = template(lead);
export const noteTemplate = template(note);

export const FILES: [name: string, source: string][] = [
  ["dashboard.astro", page],
  ["DashboardLead.astro", lead],
  ["DashboardNote.astro", note],
];
