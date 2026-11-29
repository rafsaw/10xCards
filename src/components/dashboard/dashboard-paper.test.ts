import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Source-level guards for the /dashboard Paper migration, following the technique
 * src/components/review/review-paper.test.ts and
 * src/components/library/library-paper.test.ts established: read a shipped file as
 * text and assert over it, rather than rendering — this repo has no jsdom/RTL harness.
 *
 * These cover the acceptance criteria a grep can genuinely settle. The clauses about
 * *rendered* size, greyscale legibility and per-viewport scroll (AC4's rendered half,
 * AC11's scroll half, AC14) are verified by the manual walkthrough instead and recorded
 * in the PR body.
 *
 * Source: .ai/specs/2026-08-26-screen-migration-dashboard.md
 */

const DASHBOARD_DIR = fileURLToPath(new URL(".", import.meta.url));
const SRC_DIR = fileURLToPath(new URL("../..", import.meta.url));

const page = readFileSync(join(SRC_DIR, "pages", "dashboard.astro"), "utf8");
const lead = readFileSync(join(DASHBOARD_DIR, "DashboardLead.astro"), "utf8");
const note = readFileSync(join(DASHBOARD_DIR, "DashboardNote.astro"), "utf8");

/**
 * The markup half of an .astro file — everything after the closing `---` of the
 * frontmatter. The heading-level assertions below must read this and not the whole
 * file: both components document their own heading levels in prose, and a negative
 * assertion over the raw source would match the comment rather than the template.
 */
const template = (source: string): string => source.split(/^---$/m)[2] ?? "";
const leadTemplate = template(lead);
const noteTemplate = template(note);

const FILES: [name: string, source: string][] = [
  ["dashboard.astro", page],
  ["DashboardLead.astro", lead],
  ["DashboardNote.astro", note],
];

describe("AC1 — no legacy utility and no colour literal survives on /dashboard", () => {
  const LEGACY = [/\bbg-cosmic\b/, /\bbackdrop-blur/, /\brounded-2xl\b/, /\bbg-gradient-to-/, /\btext-white\b/];

  it.each(FILES)("%s carries no legacy surface utility", (_name, source) => {
    for (const pattern of LEGACY) {
      expect(source).not.toMatch(pattern);
    }
  });

  const PALETTE_SCALE =
    /\b(?:bg|text|border|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;

  it.each(FILES)("%s carries no Tailwind palette-scale colour utility", (_name, source) => {
    expect(source).not.toMatch(PALETTE_SCALE);
  });

  it.each(FILES)("%s carries no white/N or black/N opacity utility", (_name, source) => {
    expect(source).not.toMatch(/\b(?:bg|text|border|from|to|via)-(?:white|black)\/\d{1,3}\b/);
  });

  it.each(FILES)("%s carries no hex, rgb() or oklch() colour literal", (_name, source) => {
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\brgba?\(/);
    expect(source).not.toMatch(/\boklch\(/);
  });
});

describe("AC2 and Q2 — the page paints its own Paper ground at the reading measure", () => {
  it("the wrapper carries the Paper ground instead of relying on the body gradient", () => {
    expect(page).toMatch(/<div class="bg-background text-foreground min-h-screen p-4">/);
  });

  it("the container is the 66ch reading column the other single-region pages use", () => {
    // Q2: /dashboard joins /generate, /review and /settings rather than /library —
    // three short sentences and some links are exactly the prose column
    // --container-content exists for. A visible desktop layout change, by decision.
    expect(page).toMatch(/<div class="max-w-content mx-auto space-y-6 py-8">/);
    expect(page).not.toMatch(/max-w-3xl/);
  });

  it("the header is PageHeader, and the accessible name Dashboard survives verbatim", () => {
    expect(page).toMatch(/<PageHeader title="Dashboard" \/>/);
    expect(page).not.toMatch(/<h1\b/);
  });
});

describe("AC4 and Q3 — the lead recipe, with a quiet eyebrow above a loud statement", () => {
  const EYEBROW_CLASSES = 'class="text-meta text-muted-foreground font-sans tracking-wide uppercase"';

  it("the eyebrow carries the text-meta --muted-foreground recipe, with no font-medium", () => {
    // Q3: the recipe is ReviewSession.tsx:205's verbatim, sans substituted for serif.
    // No weight is added ahead of the walkthrough. If the fallback is ever taken, this
    // assertion and AC4 are amended in the same commit. The class list is identical in
    // both components; only the element carrying it differs, which is what the two
    // assertions below pin.
    expect(lead).toContain(EYEBROW_CLASSES);
    expect(lead).not.toMatch(/font-medium/);
    expect(note).toContain(EYEBROW_CLASSES);
    expect(note).not.toMatch(/font-medium/);
  });

  it("the eyebrow is a plain p in the lead, so the statement can be the heading", () => {
    expect(lead).toMatch(/<p class="text-meta text-muted-foreground font-sans tracking-wide uppercase">\{label\}<\/p>/);
    expect(leadTemplate).not.toMatch(/<h[13]\b/);
  });

  it("the note's eyebrow is an h3, one level below the lead's statement h2", () => {
    // The two tiers are peers in the outline unless this holds — and four of the five
    // cues that separate them are visual, so the structure is the only place a screen
    // reader can learn the rank (WCAG 2.2 §1.3.1).
    expect(note).toMatch(
      /<h3 class="text-meta text-muted-foreground font-sans tracking-wide uppercase">\{label\}<\/h3>/,
    );
    expect(noteTemplate).not.toMatch(/<h2\b/);
  });

  it("the statement is the h2 — text-title at full --foreground, the largest text below the h1", () => {
    expect(lead).toMatch(/<h2 class="text-foreground text-title font-sans">\{statement\}<\/h2>/);
    // Nothing on the page or in the two components outranks it: text-display belongs to
    // PageHeader's h1 alone.
    for (const [, source] of FILES) {
      expect(source).not.toMatch(/text-display/);
    }
  });

  it("the note's body is small and muted, so the two tiers differ in size and colour", () => {
    expect(note).toMatch(/<p class="text-muted-foreground text-sm"><slot \/><\/p>/);
  });

  it("the lead has no top hairline and the note is separated by exactly one", () => {
    expect(lead).toMatch(/<section class="space-y-3">/);
    expect(lead).not.toMatch(/border/);
    expect(note).toMatch(/<section class="border-border space-y-1 border-t pt-4">/);
  });

  it("neither component carries a surface fill or a shadow (principles 1 and 4)", () => {
    for (const source of [lead, note]) {
      expect(source).not.toMatch(/\bbg-[a-z]/);
      expect(source).not.toMatch(/\bshadow-[a-z]/);
    }
  });
});

describe("AC5 — the both-waiting state is a lead plus a hairline note, never two peers", () => {
  const reviewWaiting = /state\.kind === "review-waiting" && \(([\s\S]*?)\n {6}\}/.exec(page)?.[1] ?? "";

  it("the branch was found", () => {
    expect(reviewWaiting).not.toBe("");
  });

  it("its lead carries the one filled action, an anchor to /review", () => {
    expect(reviewWaiting).toMatch(/<DashboardLead label="Next up" statement=\{dueSentence\(state\.dueCount\)\}>/);
    expect(reviewWaiting).toMatch(
      /<a href="\/review" class:list=\{buttonVariants\(\)\}>\s*\n\s*Start review session\s*\n\s*<\/a>/,
    );
    expect((reviewWaiting.match(/class:list=\{buttonVariants\(\)\}/g) ?? []).length).toBe(1);
  });

  it("Also waiting is a note whose only control is an underlined text link", () => {
    expect(reviewWaiting).toMatch(/<DashboardNote label="Also waiting">/);
    expect(reviewWaiting).toMatch(/\{alsoWaitingSentence\(state\.alsoWaitingDrafts\)\}/);
    expect(reviewWaiting).toMatch(/<a href="\/generate" class="text-link text-sm underline underline-offset-4">/);
    expect(reviewWaiting).toMatch(/state\.alsoWaitingDrafts !== null &&/);
  });
});

describe("AC6 — at most one filled action per state, and every action is a link", () => {
  it("no file contains a literal button element", () => {
    for (const [, source] of FILES) {
      expect(source).not.toMatch(/<button\b/);
    }
  });

  it("the filled action is an anchor wearing buttonVariants(), never a <Button> element", () => {
    // The spec's recorded fallback, taken at the walkthrough. <Button asChild> merges
    // its classes correctly from JSX but NOT from an Astro template: Astro hands React
    // an HTML-string child, Radix Slot cannot clone a string, and the whole class list
    // is silently dropped — the walkthrough caught an unstyled, transparent anchor.
    // Applying buttonVariants() to the anchor keeps the filled recipe, keeps every
    // action an <a href>, and keeps the page free of any real <button>, which is what
    // AC6 exists to protect. AC6 and this assertion were amended together.
    expect(page).not.toMatch(/<Button\b/);
    expect(page).toMatch(/import \{ buttonVariants \} from "@\/components\/ui\/button";/);
    expect((page.match(/class:list=\{buttonVariants\(\)\}/g) ?? []).length).toBe(4);
  });

  it("every filled action points at a real route, and no state branch carries two", () => {
    for (const match of page.matchAll(/<a href="([^"]+)" class:list=\{buttonVariants\(\)\}>/g)) {
      expect(match[1]).toMatch(/^\/(review|generate|library)$/);
    }
    const branches = page.split(/state\.kind === /).slice(1);
    for (const branch of branches) {
      expect((branch.match(/class:list=\{buttonVariants\(\)\}/g) ?? []).length).toBeLessThanOrEqual(1);
    }
  });

  it("buttonVariants is called bare, so every action takes the one filled default", () => {
    expect(page).not.toMatch(/buttonVariants\(\{/);
  });
});

describe("AC7 and Q1 — the read-only state announces itself through Notice", () => {
  const readOnly = /state\.kind === "read-only" && \(([\s\S]*?)\n {6}\}/.exec(page)?.[1] ?? "";

  it("both user-visible strings survive, as Notice's title and body", () => {
    expect(readOnly).toMatch(/<Notice variant="warning" title="Your account is read-only" titleAs="h2">/);
    expect(readOnly).toMatch(
      /While deletion is pending you can browse your cards, but you can't review, generate, or edit them\. Cancel\s*\n\s*the deletion in the banner above to continue\./,
    );
  });

  it("the title renders as a real h2, not a bold paragraph", () => {
    // This state renders a heading on origin/main. Routing the same words through
    // Notice's default `<p class="font-bold">` title would delete the only outline
    // entry between the h1 and the library note, so the state's name would be
    // unreachable by heading navigation (WCAG 2.2 §1.3.1) — a regression, not a
    // trade. The role=status/aria-live=polite pair below cannot stand in for it:
    // Notice renders here with no `client:` directive, so it is static server markup,
    // and a live region that already holds its content at load announces nothing.
    expect(readOnly).toMatch(/<Notice variant="warning" title="Your account is read-only" titleAs="h2">/);

    const notice = readFileSync(join(SRC_DIR, "components", "ui", "Notice.tsx"), "utf8");
    expect(notice).toMatch(/titleAs\?: "p" \| "h2" \| "h3";/);
    expect(notice).toMatch(/titleAs = "p"/);
    expect(notice).toMatch(/<TitleTag className="font-bold">\{title\}<\/TitleTag>/);
  });

  it("the warning variant still supplies role=status and aria-live=polite", () => {
    const notice = readFileSync(join(SRC_DIR, "components", "ui", "Notice.tsx"), "utf8");
    expect(notice).toMatch(/const role = variant === "error" \? "alert" : "status";/);
    expect(notice).toMatch(/const ariaLive = variant === "error" \? "assertive" : "polite";/);
  });

  it("no review, generate or draft action is offered in this state", () => {
    expect(readOnly).not.toMatch(/href="\/review"/);
    expect(readOnly).not.toMatch(/href="\/generate"/);
    expect(readOnly).not.toMatch(/<Button\b/);
  });

  it("Browse library is reachable exactly once — only when the library note is absent", () => {
    expect(readOnly).toMatch(/libraryText === null &&/);
    expect((readOnly.match(/href="\/library"/g) ?? []).length).toBe(1);
  });
});

describe("AC8 — the load-error state announces itself and precedes its three links", () => {
  const errorBranch = /state\.kind === "error" && \(([\s\S]*?)\n {6}\}/.exec(page)?.[1] ?? "";

  it("the message renders through Notice variant=error, which carries role=alert, with a real h2 title", () => {
    // Matches the read-only state's fix (AC7): a static SSR Notice with no `client:`
    // directive announces nothing via aria-live, since live regions only announce
    // changes after load. The heading is what makes this state reachable by heading
    // navigation (WCAG 2.2 §1.3.1).
    expect(errorBranch).toMatch(/<Notice variant="error" title="Dashboard failed to load" titleAs="h2">/);
    expect(errorBranch).toMatch(/We couldn't load your dashboard right now\. Try refreshing the page\./);
  });

  it("the message precedes the three links in DOM order", () => {
    const messageAt = errorBranch.indexOf("<Notice");
    const linksAt = errorBranch.indexOf('href="/review"');
    expect(messageAt).toBeGreaterThanOrEqual(0);
    expect(linksAt).toBeGreaterThan(messageAt);
  });

  it("all three links render in the text-link recipe, and none is a filled button", () => {
    for (const href of ["/review", "/generate", "/library"]) {
      expect(errorBranch).toMatch(
        new RegExp(`<a href="${href}" class="text-link text-sm underline underline-offset-4">`),
      );
    }
    expect(errorBranch).not.toMatch(/<Button\b/);
    expect(errorBranch).toMatch(/<div class="flex flex-wrap items-center gap-3">/);
  });

  it("no numeric count can render — the branch names none of the count sentences", () => {
    expect(errorBranch).not.toMatch(/dueSentence|draftsWaitingSentence|alsoWaitingSentence|librarySentence/);
  });

  it("not-configured is an error Notice too, with its operator-facing copy verbatim", () => {
    expect(page).toMatch(/<Notice variant="error" title="Dashboard unavailable" titleAs="h2">/);
    expect(page).toMatch(/Supabase is not configured — your dashboard cannot be loaded\./);
  });
});

describe("AC9 — every user-visible sentence is byte-identical to what main rendered", () => {
  it("the caught-up and new-account statements survive verbatim", () => {
    expect(page).toMatch(/statement="Nothing is due right now\. Cards come back when their interval is up\."/);
    expect(page).toMatch(
      /statement="You have no cards yet\. Paste a passage and 10xCards drafts question-and-answer cards for you to review before anything is saved\."/,
    );
  });

  it("every action label survives verbatim", () => {
    for (const label of [
      "Start review session",
      "Check generated cards",
      "Generate more cards",
      "Create your first cards",
      "Add a card by hand",
      "Browse library",
      "Generate cards",
    ]) {
      expect(page).toContain(label);
    }
  });

  it("every heading main rendered on this page still has a label at its call site", () => {
    // The words survive one-for-one; what changed is which element carries them —
    // see the AC4 block for the lead/note heading levels.
    expect((page.match(/label="Next up"/g) ?? []).length).toBe(2);
    expect(page).toMatch(/label="All caught up"/);
    expect(page).toMatch(/label="Start your first deck"/);
    expect(page).toMatch(/label="Also waiting"/);
    expect(page).toMatch(/label="Your library"/);
  });
});

describe("AC10 — the components' call sites, and not one legacy const survives", () => {
  it("DashboardLead has four call sites, one per state that answers what now?", () => {
    expect((page.match(/<DashboardLead\b/g) ?? []).length).toBe(4);
    for (const kind of ["review-waiting", "drafts-waiting", "caught-up", "new-account"]) {
      expect(page).toMatch(new RegExp(`state\\.kind === "${kind}"`));
    }
  });

  it("DashboardNote has two call sites — Also waiting and Your library", () => {
    expect((page.match(/<DashboardNote\b/g) ?? []).length).toBe(2);
  });

  it("none of the eleven legacy class consts is declared any more", () => {
    for (const name of [
      "headingClass",
      "sectionClass",
      "sectionHeadingClass",
      "bodyClass",
      "primaryLinkClass",
      "asideClass",
      "asideHeadingClass",
      "asideBodyClass",
      "textLinkClass",
      "actionsClass",
      "noticeClass",
    ]) {
      expect(page).not.toMatch(new RegExp(`\\b${name}\\b`));
    }
  });

  it("the px-6 alignment hack the padded card required is gone", () => {
    expect(page).not.toMatch(/\bpx-6\b/);
  });
});

describe("AC11 — the page stays server-rendered, with no island and no placeholder", () => {
  it.each(FILES)("%s declares no client: directive", (_name, source) => {
    expect(source).not.toMatch(/client:(load|idle|visible|media|only)/);
  });

  it.each(FILES)("%s contains no skeleton or spinner markup", (_name, source) => {
    // The page's own comment explains *why* there is no skeleton, so the ban is on
    // markup, not on the word: a rendered class or element, never a code comment.
    expect(source).not.toMatch(/animate-pulse|animate-spin/);
    expect(source).not.toMatch(/class(?:Name)?="[^"]*(?:skeleton|spinner)/i);
    expect(source).not.toMatch(/<(?:Skeleton|Spinner)\b/);
  });
});

describe("AC15 — no Section, no EmptyState, and no new registry primitive", () => {
  it("the page renders neither Section nor EmptyState", () => {
    expect(page).not.toMatch(/<Section\b/);
    expect(page).not.toMatch(/<EmptyState\b/);
    expect(page).not.toMatch(/from "@\/components\/ui\/(Section|EmptyState)"/);
  });

  it("both new components live under src/components/dashboard/, not the ui registry", () => {
    expect(page).toMatch(/import DashboardLead from "@\/components\/dashboard\/DashboardLead\.astro";/);
    expect(page).toMatch(/import DashboardNote from "@\/components\/dashboard\/DashboardNote\.astro";/);
  });
});

describe("AC16 — the PR #31 reasoning survives its expression being replaced", () => {
  it("the page still records the two-tier requirement and where it now lives", () => {
    expect(page).toMatch(/UX review of PR #31/);
    expect(page).toMatch(/`DashboardLead`/);
    expect(page).toMatch(/`DashboardNote`/);
    expect(page).toMatch(/\.ai\/specs\/2026-08-26-screen-migration-dashboard\.md/);
  });
});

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

/**
 * Decision (#43, option 1): /dashboard keeps the standard PageHeader. Its 32px title
 * outweighs the 20px lead sentence, but five screens share one PageHeader treatment and
 * shell consistency wins over making /dashboard the exception. A quieter-title variant
 * was tried (PR #54) and rejected after preview. Revisit only together with a quiet
 * heading variant for Section.
 */
describe("the dashboard keeps the standard PageHeader (#43 decision)", () => {
  const header = readFileSync(join(DASHBOARD_DIR, "..", "ui", "PageHeader.tsx"), "utf8");

  it("dashboard.astro renders the unmodified PageHeader", () => {
    expect(page).toMatch(/<PageHeader title="Dashboard" \/>/);
  });

  it("PageHeader has no per-screen title variant and keeps text-display", () => {
    expect(header).not.toMatch(/quiet/);
    expect(header).toMatch(/text-display text-foreground/);
  });
});
