# Repository Guidelines

10xCards is an AI-assisted spaced-repetition flashcard MVP: Astro 6, React 19, TypeScript, Tailwind 4, Supabase Auth, Cloudflare Workers. Core slices are built (AI generation, atomic save, manual CRUD, SRS review, account deletion); see `context/foundation/roadmap.md` for slice status.

## Agent Tripwires

- Committing runs `npx lint-staged` (`.husky/pre-commit`), held to a ~3s budget: `prettier --write` on staged `*.{ts,tsx,astro,json,css,md}`, then `scripts/check-file-tokens.mjs` on staged `*.{ts,tsx,astro,css}`. Expect staged files to change — re-stage after.
- The hook deliberately does NOT run `eslint`, `typecheck`, `build`, or tests: type-aware ESLint costs ~2.7s for a single file. Lint is CI's job and yours before you declare a task done (`npm run lint`). Don't add a task to the hook without timing it.
- The size gate fails the commit for any file over the threshold in `ratchet.config.json` (~5000 tokens, `bytes / 4`) and prints how to split it. Override the threshold for one run with `MAX_FILE_TOKENS`, bypass a justified exception with `SKIP_FILE_SIZE_CHECK=1`.
- CI (`@.github/workflows/ci.yml`) gates push/PR to `main`; read the file for the steps it runs. It deliberately omits `test:integration` and `test:e2e` (credentials and a running app) — verify those locally, against the local Supabase stack (`npm run db:setup`). The agent workflows (`.github/workflows/agent-*.yml`) start their own throwaway stack on the runner.
- A PR adding a destructive migration fails the `migration-guard` job unless it carries the `risk-high` label and a `## Deploy order` section. See `BACKWARD_COMPATIBILITY.md`.
- Never overwrite `context/` — the 10x-workflow source of truth (PRD, tech-stack, plans). `context/archive/**` and `context/foundation/archive/**` are immutable.

## Steering docs

Repo-local reference, none of it loaded by default. Each line says when to reach for it.

- `CODING_STANDARDS.md` — the judgement calls no linter can make. Read when writing or reviewing code.
- `CODE_REVIEW.md` — the severity-graded review checklist: data isolation and RLS, auth guards, the read-only account state, input validation, response shapes, the Workers runtime, migrations. Read before reviewing a diff.
- `BACKWARD_COMPATIBILITY.md` — the protected contract surfaces (HTTP routes and response shapes, DB schema, user-visible URLs, env var names, `App.Locals`, the Retention write-lock, `src/lib/sm2.ts`, accessible names the E2E suite binds to) and the required path for changing one. Read before touching any of them.
- `src/modules/README.md` — the deep-module convention: a module's entry points are its root files, everything in a subfolder is private, `npm run lint:boundaries` enforces it. Read before adding a module or importing one.
- `SDLC.md` — ticket lifecycle, the label state machine, the QA gate, the validation gate. Read when moving a ticket or a PR through the process.

## Agent skills

### Issue tracker

Issues live as GitHub issues in `rafsaw/10xCards`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Browser

agent-browser lets you drive a real browser through the app from the
terminal: open a page, click, and read the DOM back. Use it to check a change
that `typecheck` and `test` cannot see, and to answer a question about the
page yourself rather than asking the person you are working for. See
`docs/agents/agent-browser.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Project Structure & Module Organization

- `src/pages/` — routes and API endpoints (`src/pages/api/auth/*.ts`).
- `src/components/` — Astro/React components; primitives in `ui/`, auth forms in `auth/`.
- `src/layouts/` Astro layouts; `src/styles/global.css` global styles.
- `src/lib/` — shared helpers (Supabase setup, config checks).
- `src/modules/` — deep modules; import their entry points only (`src/modules/README.md`).
- `src/middleware.ts` enforces route protection via `PROTECTED_ROUTES`.
- `public/` assets; `supabase/` local config; `context/` 10x-workflow notes.

## Build, Test, and Development Commands

Node `22.14.0` (`.nvmrc`); install with `npm install`.

- `npm run db:setup` — bring the local Supabase stack up (Docker) and write its URL/keys into
  `.env` and `.dev.vars`. Applies `supabase/migrations/` and `supabase/seed.sql`, which seeds one
  confirmed user: `test@10xcards.local` / `test1234`. `npm run db:reset` re-applies both;
  `npm run db:env` only rewrites the `SUPABASE_*` lines. Every suite runs against this stack.
- `npm run dev` / `preview` — dev server and production preview.
- `npm run build` — production build for Cloudflare.
- `npm run lint` / `lint:fix` — type-aware ESLint, optionally auto-fixing.
- `npm run typecheck` — `astro sync && astro check`.
- `npm run format` — Prettier across the repo.
- `npm test` / `test:watch` — Vitest unit tests; `npm run test:integration` — Vitest integration suite (`vitest.integration.config.ts`).
- `npm run test:e2e` — Playwright end-to-end tests (`tests/e2e/`).
- `npm run test:mutation` — diff-based Stryker mutation testing (see Verification checks).
- `npx astro sync` — regenerate Astro types; CI runs this before lint/build.

## Coding Style & Naming Conventions

Write application logic in TypeScript; keep pages and layouts as `.astro` files. Formatting follows `@.prettierrc.json` (`printWidth: 120`, double quotes). ESLint runs strict type-checked TypeScript plus React Hooks, React Compiler, Astro, and jsx-a11y rules; prefix intentionally unused identifiers with `_`.

Name React components `PascalCase.tsx`, route files with lowercase paths, and utilities lowercase or kebab-case.

## Testing Guidelines

Vitest is the runner: unit/integration specs are colocated as `*.test.ts` / `*.integration.test.ts` next to source (e.g. `src/pages/api/reviews.test.ts`), with a shared harness, two-user fixture, and scoped Supabase mock under `test/integration/`. Playwright drives end-to-end specs in `tests/e2e/` (auth setup/teardown included; see `tests/e2e/AGENTS.md`). Stryker (`@stryker-mutator/vitest-runner`) is available for mutation testing.

Validate changes with `npm run lint`, `npm run build`, the relevant test suite (`npm test`, `npm run test:integration`, and/or `npm run test:e2e`), and manual checks of affected routes (`/auth/*`, `/dashboard`, `/library`, `/generate`, `/review`). New tests: colocate `*.test.ts`/`*.test.tsx`; integration specs use the `test/integration/` harness, E2E specs follow the rules in `tests/e2e/AGENTS.md` and are modelled on `tests/e2e/seed.spec.ts`.

## Verification checks

Do these checks in this order before you report a change below `src/` as complete:

1. `npm run lint`
2. `npm run typecheck`
3. `npm run build`
4. `npm test` (plus `npm run test:integration` / `npm run test:e2e` when the change touches what they cover)
5. `npm run test:mutation`

Then do the manual check of the affected routes, as Testing Guidelines describes.

### About `npm run test:mutation`

This command does mutation testing with Stryker (`scripts/mutate-diff.ts` + `stryker.config.mjs`). It examines only the `.ts` and `.tsx` files below `src/` that the current change touches. A file counts as touched if a commit changed it after the branch left `main`, or if it is uncommitted now. Test files and `*.d.ts` are excluded, and so is `.astro` — Stryker has no mutators for it.

Run this command from the top of the repository. With no changed source file it prints "nothing to mutate" and exits 0.

One limitation: a file that a structural test reads as source text (the `readFileSync` guards in `*-paper.test.ts` and friends) cannot be mutated — Stryker's instrumentation rewrites that text, so the dry run already fails, as `src/lib/review-hint.ts` does through `src/components/review/review-paper.test.ts`; skip such a file and verify it by the test it fails.

A mutant that survives is a comment about the test, not about the source. The suite is green, but it does not pin the behaviour down. For each survivor, do one of these:

- Make the test stronger, until it fails against the mutant.
- Record why the behaviour is unspecified, and why you accept the mutant.

The command is a full `stryker run` on a small number of files. Thus it is quick enough to use for each change. Note `concurrency: 1` in `stryker.config.mjs`: the Astro Cloudflare adapter crashes in parallel Stryker workers, so a wide file list costs real time.

The command also uses the `incremental` mode of Stryker. This mode keeps the results in `reports/stryker-incremental.json`, which is local and gitignored. After you correct one survivor, the next run examines again only the mutants that your correction can affect.

To read the report, see the `mutation-testing` skill.

## Commit & Pull Request Guidelines

Recent history uses short, task-oriented messages prefixed with lesson/tool context (`m1l4 - ...`). Match it: imperative mood, subject ≤ ~72 characters, same lesson/tool prefix.

PRs should include a summary, validation steps, lesson/issue context, and screenshots for UI changes. Lint and build locally before pushing — CI does not gate `main` (see Agent Tripwires).

## Security & Configuration Tips

Copy `.env.example` to `.env` and `.dev.vars`; see `@README.md` for full Supabase setup. Never commit real `SUPABASE_URL`/`SUPABASE_KEY` values; store production secrets in Cloudflare and GitHub repository secrets.
