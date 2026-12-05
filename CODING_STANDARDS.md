# Coding standards

The judgement calls for 10xCards — Astro 6 (`output: "server"`, Cloudflare adapter), React 19 islands, TypeScript, Tailwind 4, Supabase with RLS, Vitest, Playwright.

Read during review, not implementation. Everything a tool can decide is left to the tool: Prettier owns formatting, type-aware ESLint owns `any`, non-null `!`, unused identifiers, hook rules and a11y, `astro check` owns types, `lint:boundaries` owns deep imports it can see in the TypeScript graph, and `migration-guard` owns destructive migrations. A rule that lands here is one no check could substitute for. The severity-graded, repo-specific checklist is `CODE_REVIEW.md`; this file is the smaller set of calls that need a reader's judgement.

## The why lives in exactly one place

A decision's rationale has one home. A migration header, a code comment, or a README that restates an ADR's reasoning is duplication: two copies drift, and the reader cannot tell which one is current.

```sql
-- SM-2 replaces Leitner Boxes as the review schedule (see docs/adr/0002-sm2-for-review-schedule.md).
alter table public.cards rename column box to repetition;
```

One line naming the decision and where it lives, then the statement. Not the trade-off, not the rejected alternatives, not what it means for existing rows — that is the ADR's job.

Three homes, three genres:

- **ADR** (`docs/adr/`) — the decision and the costs accepted with it. A paragraph is a complete ADR; see the format the `domain-modeling` skill carries.
- **Algorithm doc** (`docs/sm2-algorithm.md` is the model) — the arithmetic, and the oracle tests are worked out from. Never derived from the implementation: when the doc and the code disagree, the code is wrong.
- **Code comment** — how _this_ line does it, and the trap that is not visible from reading it.

Flag the restatement, not the pointer. More pointers to one source is the goal.

## Narrow a value rather than asserting it

A value that can be absent gets a check, and the check is what the rest of the function reads. This is the standard the type checker cannot finish for you: it catches `!` and `any`, but not a narrowing that TypeScript legitimately drops again.

```ts
// `marker` is `string | null` on the describe scope; the narrowing does not
// survive into a callback, so hold the narrowed value.
const front = marker;
if (!front) throw new Error("marker not set");
await page.getByRole("textbox", { name: "Front" }).fill(front);
```

Request bodies arrive as `unknown` and are narrowed by hand. The reference pattern is `readCardFields` in `src/modules/card-write/index.ts`, the module's entry point; the helpers under `lib/` are private to the module.

## Say what is true, not what is reassuring

A comment, a test name, or a PR body that claims more than the code delivers is worse than silence: the next reader stops checking. Prefer the honest narrower claim.

```ts
// Pins the two label lists to each other.
// NOT: "keeps the labels from being a second source of truth" — they still are.
```

The same bar applies to evidence. "Validation gate green" means the gate ran, all of it; a suite that could not run gets named as unrun, not omitted. A test whose name states a risk it does not exercise is a finding even when it passes — verify it by breaking the thing it guards.

## One source of truth for a contract the tests bind to

When a literal appears in both the code and a test that greps the code, say which one leads. `src/components/review/review-paper.test.ts` asserts on `ReviewSession.tsx`'s source text, so a class string, an `aria-keyshortcuts` value or a label is pinned in two places at once. Two live with it:

- `prettier-plugin-tailwindcss` reorders class strings, so write the assertion against formatted source, never against what you typed.
- A test rewritten to match a change it was meant to catch has stopped being a test. Changing the assertion is fine when the contract changed on purpose; say so.

## Assert on rendered output, not on source text

Thirteen test files in `src/` read their own subject with `readFileSync` and match its source text. That pattern is load-bearing for `.astro` — no runner in this repo executes frontmatter — and it is fine for anything structural: that a string is present, that an import has a given shape, that a class name survived a refactor.

It is not fine for a claim about behaviour. A grep for `aria-live` proves the characters exist, not that the live region holds what the user hears; `review-paper.test.ts` is named for the page it greps precisely because that is the limit of what it checks. Two things follow:

- **A behavioural claim renders.** `renderToStaticMarkup` from `react-dom/server` works under `vitest.config.ts`'s `environment: "node"` with no jsdom or RTL harness, so "no DOM runner here" is not a reason to grep. Render the component, read the markup, assert on that. The test name has to be honest about which one it did — a source grep named "announces only the at-limit message" claims more than it can see.
- **A source-text test is outside the mutation gate.** Stryker's instrumentation rewrites the very text the test reads, so the dry run fails and the file is skipped (AGENTS.md says so, and `src/lib/review-hint.ts` is the worked example). Every grep-only test is therefore a file no mutant is ever thrown at. That is the cost; pay it only where rendering cannot reach.

## UI copy lives with the component

A user-visible string belongs in the component that shows it. `src/lib/` is shared domain logic — parsing, validation, the Supabase queries a route needs — and a file there changes for API reasons. Push a counter's format or a limit's wording into it and it changes for wording reasons too, which is the Divergent Change smell with a long fuse: `card-tag.ts` owns `MAX_TAG_LENGTH` because the API validates against it, and that is not a reason for it to own the sentence the input shows at the cap.

The constant and the sentence are different things, and the pull to co-locate them is the trap. Share the number, keep the words: the component imports `MAX_TAG_LENGTH` and writes its own copy. A string that genuinely has two component callers is a real question — answer it with a shared component, not a shared `lib` export.

## A module's interface is its root files

`src/modules/*` are deep modules: a lot of behaviour behind a small interface, where the interface is the module's **entry points** — the files at the module root — and anything in a subfolder is implementation. `npm run lint:boundaries` (dependency-cruiser, a CI step next to `lint`) errors on a deep import, and `src/modules/README.md` states the four rules. Three things it cannot decide are left here.

**The blind spot is `.astro`.** dependency-cruiser follows the TypeScript graph only, so a deep import written in frontmatter — `@/modules/dashboard-view/lib/counts` — is a finding the gate stays green on. Pending: an ESLint `no-restricted-imports` rule over `**/*.astro`, which retires this paragraph.

**Widening the interface is a decision, not a convenience.** Exporting from a root file so one outsider can reach it is how a deep module becomes a shallow one, and the gate reads it as compliant because it is. Ask what the caller actually needs: usually the answer is more behaviour behind the existing call, not another export. `dashboard-view` has three entry points and each has a stated second caller — `client.ts`'s is the real-RLS integration suite, which cannot inject a scoped client any other way. A root file that exists for one call site, or a barrel that re-exports a subtree, is the finding.

**A page asks the module, not the database.** Once a module owns a feature's data, the page that renders it stops importing `@/lib/supabase`: it hands over what only a request has — `Astro.request.headers`, `Astro.cookies` — and the module builds its own client (`dashboard.astro` is the worked example). The point is reach, not tidiness: an `.astro` frontmatter is the one place in this repo no test can execute, so a client constructed there takes its `null`-when-unconfigured branch out of every suite. Scoped to features a module already owns — `generate.astro`, `library.astro` and `review.astro` have no module yet, and that is not a finding until their data moves behind one and the import stays.

## Match the surrounding file

The file wins on anything local to it — naming, the shape of a helper, how errors are threaded — but never over a rule above it. Where a file contradicts one of those, the rule wins and the file is what to fix: a long migration header does not license the next long migration header. Fix it in the same diff when it is the file you are already touching, and raise it as a finding when it is not.
