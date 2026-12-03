import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Source-level guards for the landing gateway, following the technique
 * src/pages/settings.test.ts and src/pages/generate.test.ts established: read a shipped
 * file as text and assert over it, rather than rendering — this repo has no jsdom/RTL
 * harness.
 *
 * The rendered half of these criteria — that the page paints ink-on-paper with no
 * gradient anywhere in the viewport, and that `scrollWidth` never exceeds the viewport
 * width — is not greppable. It is verified by the browser walk in
 * `.ai/runs/2026-08-26-bg-cosmic-cleanup/ui-walk.mjs` and recorded in the PR.
 *
 * Source: .ai/specs/2026-08-26-bg-cosmic-cleanup.md; AC4 rewritten for issue #143.
 */

const PAGES_DIR = fileURLToPath(new URL(".", import.meta.url));
const page = readFileSync(join(PAGES_DIR, "index.astro"), "utf8");
const reviewSession = readFileSync(join(PAGES_DIR, "../components/review/ReviewSession.tsx"), "utf8");

/**
 * The page with its Astro comment blocks removed.
 *
 * The gateway documents its own choices in an Astro comment block — which prettier
 * reformats onto its own lines, so the pattern below tolerates whitespace inside the
 * braces — and that prose quotes
 * the very markup some of these assertions count — the link-as-button pattern, spelled
 * out. Counting against the raw source therefore reports two filled controls where the
 * page renders one. Assertions about *what the page renders* read this; assertions about
 * what the file must not contain anywhere (colour literals, legacy utilities) keep
 * reading the raw source, because a legacy class is not made acceptable by sitting in a
 * comment.
 */
const markup = page.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "");

describe("AC2 — the landing carries no colour literal and no palette-scale utility", () => {
  it("has no hex, rgb() or oklch() colour literal", () => {
    expect(page).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(page).not.toMatch(/\brgba?\(/);
    expect(page).not.toMatch(/\boklch\(/);
  });

  it("uses no Tailwind palette-scale colour utility", () => {
    const paletteHues =
      "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
    expect(page).not.toMatch(new RegExp(`\\b(?:bg|text|border|from|to|via)-(?:${paletteHues})-\\d{2,3}\\b`));
  });

  it("uses no white/N or black/N opacity utility", () => {
    expect(page).not.toMatch(/\b(?:bg|text|border|from|to|via)-(?:white|black)\/\d{1,3}\b/);
  });
});

describe("AC3 — no legacy surface utility survives on the landing", () => {
  // The glass recipe Welcome.astro carried. `shadow-` is included because Paper allows
  // exactly one shadow and it belongs to Dialog, Popover, Tooltip and Toast — never to a
  // page.
  const LEGACY = [
    /\bbg-cosmic\b/,
    /\bbackdrop-blur/,
    /\brounded-2xl\b/,
    /\bbg-gradient-to-/,
    /\btext-white\b/,
    /\bshadow-/,
  ];

  it.each(LEGACY.map((pattern) => [String(pattern), pattern] as const))("carries no %s", (_label, pattern) => {
    expect(page).not.toMatch(pattern);
  });

  it("carries no decorative svg — the orbs and the star field went with Welcome.astro", () => {
    expect(page).not.toMatch(/<svg\b/);
  });
});

describe("AC4 — the landing is a wordmark bar, a hero, the loop's three steps and a footer", () => {
  // Rewritten on purpose for issue #143: the "heading, a sentence and two controls"
  // gateway was judged half-finished, so the page grew a top bar, a sample card and a
  // how-it-works row. The constraints that made the gateway Paper-native (no island, no
  // shadow, no svg, one filled control) still hold and are still pinned.
  it("paints its own Paper ground and fills the viewport so the footer sits at the bottom", () => {
    expect(page).toMatch(/<div class="bg-background text-foreground flex min-h-screen flex-col">/);
  });

  it("gives a signed-out visitor a top bar with the wordmark and a way to sign in", () => {
    const header = /<header\b[\s\S]*?<\/header>/.exec(markup)?.[0] ?? "";
    // prettier wraps these anchors, closing them as `</a\n>`; tolerate that.
    expect(header).toMatch(/<a\s+href="\/"[^>]*>10xCards<\/a\s*>/);
    expect(header).toMatch(/<a\s+href="\/auth\/signin"[^>]*>Sign in<\/a\s*>/);
  });

  it("lays the page out in a wide max-w-5xl column with no centred text, not the 66ch reading column", () => {
    expect(markup).not.toMatch(/max-w-content/);
    expect(markup).toMatch(/<main class="[^"]*\bmax-w-5xl\b[^"]*">/);
    expect(markup).toMatch(/md:grid-cols-2/);
    expect(markup).not.toMatch(/\btext-center\b/);
  });

  it("states the job in the page's one h1, the line PageHeader used to carry as its description", () => {
    const headings = markup.match(/<h1\b/g) ?? [];
    expect(headings).toHaveLength(1);
    expect(markup).toMatch(/<h1\b[^>]*>\s*Paste what you're reading\. Keep the cards worth keeping\.\s*<\/h1>/);
  });

  it("offers exactly one filled control, for the new visitor, and one outline control", () => {
    // The filled one names only its size; the outline one names its variant. Counting
    // both is what stops a second primary action being added without a decision.
    const filled = markup.match(/class:list=\{buttonVariants\(\{\s*size:\s*"lg"\s*\}\)\}/g) ?? [];
    const outline =
      markup.match(/class:list=\{buttonVariants\(\{\s*variant:\s*"outline",\s*size:\s*"lg"\s*\}\)\}/g) ?? [];
    const all = markup.match(/buttonVariants\(/g) ?? [];
    expect(filled).toHaveLength(1);
    expect(outline).toHaveLength(1);
    expect(all).toHaveLength(2);
    expect(markup).toMatch(
      /<a href="\/auth\/signup" class:list=\{buttonVariants\(\{ size: "lg" \}\)\}>Create account<\/a>/,
    );
  });

  it("wires the controls to the two auth routes", () => {
    expect(page).toMatch(/href="\/auth\/signin"/);
    expect(page).toMatch(/href="\/auth\/signup"/);
  });

  it("stacks the control row below 640px", () => {
    expect(page).toMatch(/class="flex flex-col gap-3 sm:flex-row"/);
  });

  it("shows a sample card on the review screen's card surface, both faces in the content serif", () => {
    // ReviewSession leads: the surface is read from it, so a change there fails here
    // instead of leaving the landing's copy behind.
    const surface = /<div className="([^"]*\bbg-card\b[^"]*)">/.exec(reviewSession)?.[1];
    expect(surface).toBeDefined();
    const figure = /<figure\b[\s\S]*?<\/figure>/.exec(markup)?.[0] ?? "";
    expect(figure).toContain(`class="${surface ?? ""}"`);
    expect(figure).toMatch(/>Front</);
    expect(figure).toMatch(/>Back</);
    expect(figure.match(/text-title mt-1 font-serif/g) ?? []).toHaveLength(2);
    expect(figure).toMatch(/<figcaption\b/);
  });

  it("names the four ratings the review screen offers, as text rather than controls", () => {
    // ReviewSession leads: each rating button there is a label followed by its key hint.
    const offered = [...reviewSession.matchAll(/^\s*(\w+) <KeyHint>\d<\/KeyHint>/gm)].map((m) => m[1]);
    const shown = [...(/const ratings = \[([^\]]*)\]/.exec(page)?.[1].matchAll(/"(\w+)"/g) ?? [])].map((m) => m[1]);
    expect(offered).toEqual(["Again", "Hard", "Good", "Easy"]);
    expect(shown).toEqual(offered);
    const figure = /<figure\b[\s\S]*?<\/figure>/.exec(markup)?.[0] ?? "";
    expect(figure).not.toMatch(/<button\b/);
    expect(figure).not.toMatch(/<a\b/);
  });

  it("walks through Paste, Decide and Review as an ordered list under one h2", () => {
    const section = /<section aria-labelledby="how-it-works"[\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";
    expect(section).toMatch(/<h2 id="how-it-works"[^>]*>How it works<\/h2>/);
    expect(section).toMatch(/<ol\b/);
    const titles = [...page.matchAll(/title: "(\w+)",/g)].map((m) => m[1]);
    expect(titles).toEqual(["Paste", "Decide", "Review"]);
  });

  it("quotes the source-length limits the generate form enforces", () => {
    const form = readFileSync(join(PAGES_DIR, "../components/generate/PasteAndGenerateForm.tsx"), "utf8");
    expect(form).toMatch(/between 200 and 8000 characters/);
    expect(page).toMatch(/200 to 8,000 characters/);
  });

  it("sets its own tab title instead of the layout default", () => {
    expect(page).toMatch(/<Layout title="10xCards — flashcards from what you're reading">/);
  });

  it("adds no island — the landing stays React-free", () => {
    expect(page).not.toMatch(/client:/);
    expect(page).not.toMatch(/@\/components\/ui\/PageHeader/);
  });
});

describe("AC5 — the signed-in redirect is untouched", () => {
  it("still sends an authenticated visitor to /dashboard", () => {
    expect(page).toMatch(/if \(Astro\.locals\.user\) \{/);
    expect(page).toMatch(/return Astro\.redirect\("\/dashboard"\);/);
  });
});

describe("AC10 — the starter marketing page is gone, not merely unreferenced", () => {
  it("does not import Welcome.astro", () => {
    expect(page).not.toMatch(/Welcome/);
  });

  it("does not import Topbar either — Layout renders it, and only for a signed-in user", () => {
    expect(page).not.toMatch(/Topbar/);
  });
});
