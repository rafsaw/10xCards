import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC_DIR, page } from "./dashboard-paper.fixtures";

/**
 * These began life as freeze guards for the Paper migration, asserting the data layer
 * survived verbatim *inside* `dashboard.astro`. It has since moved into the
 * `src/modules/dashboard-view/` module so it can be tested rather than grepped — see
 * that module's tests/view.test.ts and tests/view.integration.test.ts, which exercise
 * every one of these facts against a recording fake and against real RLS.
 *
 * What a grep is still the right tool for is the thing those tests cannot see: that
 * the frontmatter stays a thin caller. Logic that drifts back into an .astro
 * frontmatter becomes unreachable by any test in this repo, which is what motivated
 * the extraction — so these guards now point at the seam.
 *
 * `view` is the module's whole non-test source, read as one string: which of its files
 * a given line lives in is the module's business (and moved once already), while
 * "this logic is inside the module and not in the frontmatter" is the fact worth
 * freezing.
 */
describe("the data layer lives behind loadDashboardView, not in the frontmatter", () => {
  const MODULE_DIR = join(SRC_DIR, "modules", "dashboard-view");
  const view = ["index.ts", "client.ts", "state.ts", join("lib", "counts.ts")]
    .map((file) => readFileSync(join(MODULE_DIR, file), "utf8"))
    .join("\n");

  it("the three count queries survive verbatim, head: true included", () => {
    expect(view).toMatch(
      /\.from\("cards"\)\s*\n\s*\.select\("id", \{ count: "exact", head: true \}\)\s*\n\s*\.eq\("status", "saved"\)\s*\n\s*\.lte\("next_due_at", nowIso\)/,
    );
    expect(view).toMatch(
      /supabase\.from\("cards"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("status", "draft"\)/,
    );
    expect(view).toMatch(
      /supabase\.from\("cards"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("status", "saved"\)/,
    );
    // Three queries, three head-only counts. The fourth occurrence in the file is the
    // comment explaining what `head: true` buys, so the select recipe is what is
    // counted rather than the bare words.
    expect((view.match(/count: "exact", head: true/g) ?? []).length).toBe(3);
  });

  it("the Promise.all, the try/catch and the never-render-a-zero rule survive", () => {
    expect(view).toMatch(/const \[due, drafts, library\] = await Promise\.all\(\[/);
    expect(view).toMatch(/\} catch \{\s*\n\s*return \{ ok: false \};\s*\n\s*\}/);
    expect(view).toMatch(/if \(due\.error \|\| drafts\.error \|\| library\.error\) return \{ ok: false \};/);
  });

  it("resolveDashboardState is still what decides which state renders", () => {
    expect(view).toMatch(/const state = resolveDashboardState\(\{\s*\n\s*configured: supabase !== null,/);
    expect(view).toMatch(/librarySentence\(count\)/);
  });

  it("the page's frontmatter queries nothing and decides nothing itself", () => {
    const frontmatter = page.split(/^---$/m)[1] ?? "";

    // One call, destructured straight into the two things the template reads.
    expect(frontmatter).toMatch(/const \{ state, libraryText \} = await loadDashboardView\(\{/);
    // No Supabase query builder, no state machine, no error bookkeeping in a file no
    // test can execute.
    expect(frontmatter).not.toMatch(/\.from\("cards"\)/);
    expect(frontmatter).not.toMatch(/Promise\.all/);
    expect(frontmatter).not.toMatch(/loadError/);
    expect(frontmatter).not.toMatch(/resolveDashboardState/);
    expect(frontmatter).not.toMatch(/librarySentence/);
  });

  it("the page holds no database concern at all — not even building the client", () => {
    const frontmatter = page.split(/^---$/m)[1] ?? "";

    // The client used to be constructed here and handed in. `index.ts` owns that now,
    // so the page's whole input is the request, the clock and the read-only flag.
    expect(frontmatter).not.toMatch(/createClient/);
    expect(frontmatter).not.toMatch(/@\/lib\/supabase/);
    expect(frontmatter).toMatch(/headers: Astro\.request\.headers/);
    expect(frontmatter).toMatch(/cookies: Astro\.cookies/);
    // ...and the construction is inside the module, where a test can reach it.
    expect(view).toMatch(/createClient\(headers, cookies\)/);
  });

  it("the page imports the module only through its entry points, never its internals", () => {
    // The rule src/modules/README.md states and `npm run lint:boundaries` enforces for
    // .ts callers. dependency-cruiser cannot see .astro imports, so this is the guard
    // for this page. Root files only: no `/lib/` segment after the module name.
    const imports = [...page.matchAll(/from "(@\/modules\/[^"]+)"/g)].map((match) => match[1]);

    expect(imports.length).toBeGreaterThan(0);
    for (const specifier of imports) {
      expect(specifier.split("/").length).toBeLessThanOrEqual(4);
    }
  });

  it("the clock is passed in, never read inside the module", () => {
    expect(page).toMatch(/now: new Date\(\)/);
    expect(view).not.toMatch(/new Date\(\)/);
  });
});
