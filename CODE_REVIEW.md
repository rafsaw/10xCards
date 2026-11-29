# Code review rules

Repo-local review rules for 10xCards. Human reviewers and any AI reviewer work from this list; point a reviewing agent at this file so it applies these checks in addition to its own. Severities: **blocker / major / minor / nit**; any blocker means request changes.

Stack the rules below are derived from: Astro 6 (`output: "server"`, Cloudflare adapter), React 19 islands, TypeScript, Tailwind 4, Supabase (Auth + Postgres with RLS), Vitest, Playwright.

## Review priorities, in order

1. **Data isolation between users** — this is a multi-tenant app where every row is owned by a user. A cross-user leak is the worst thing this codebase can ship.
2. **Auth and session correctness** — who is allowed to do what.
3. **Contract stability** — HTTP routes, response shapes, DB schema (see `BACKWARD_COMPATIBILITY.md`).
4. **Correctness of the change itself**, then maintainability. Formatting is Prettier's job, not the reviewer's.

Per `CLAUDE.md` → Code review rules: do not approve a change only because tests pass — check whether the tests cover the actual risk.

## Repo-specific checks

### Data access and RLS (blocker)

- All application queries must go through the request-scoped client from `src/lib/supabase.ts` (`createClient(request.headers, cookies)`), which is built with the **anon** key and the caller's cookies so RLS applies. A `service_role` key anywhere under `src/` is a blocker — it bypasses every policy.
- Every new table needs `alter table … enable row level security` plus own-row policies for select/insert/update/delete, following the `cards_*_own` / `account_deletion_requests_*_own` pattern in `supabase/migrations/20260527150510_cards_and_account_deletion.sql`. A migration adding a user-owned table without them is a blocker.
- Handlers filter by `user_id` explicitly **in addition to** RLS (see `src/pages/api/cards.ts`). Keep that belt-and-braces pattern; removing the explicit filter "because RLS handles it" is a major finding.
- New `security definer` DB functions (the pattern used by `finalize_drafts`, `sweep_expired_account_deletions`) must scope every statement to the calling user themselves — RLS does not protect them.

### Auth guards (blocker)

- `src/middleware.ts` protects **page routes only**: `PROTECTED_ROUTES = ["/dashboard", "/generate", "/review", "/library", "/settings"]`. It does **not** cover `/api/*`. Every API handler must check `context.locals.user` itself and return 401 when absent. A new endpoint without that check is a blocker, even when the UI only calls it from a protected page.
- A new protected page must be added to `PROTECTED_ROUTES` in the same PR.

### Account retention / read-only state (blocker)

- Mutating endpoints must be built from `lockedDuringRetention` (`src/lib/api-route.ts`), which applies the write-lock before it builds a database client. An account pending deletion is read-only; a new write path that is not built from that entry point reopens the hole. An endpoint that must keep working during Retention declares that by using `exemptFromRetentionLock` — only the two lifecycle routes qualify, because refusing them would trap the user. `src/pages/api/route-entry-points.test.ts` sweeps for this: every endpoint it finds by walking the tree must come from one of the two entry points, with only the three auth routes named as exempt.
- `src/pages/api/generations.ts` is built from `lockedDuringRetention` with `{ buildsOwnClient: true }`: it surrenders the user null-check and the write-lock, and keeps only its own `createClient` call. Still the locked entry point, still 403 before anything else. The reason is written at the top of that endpoint and nowhere else; read it there before asking for this to be "made consistent", which is the wrong change.
- The two deletion-lifecycle routes, `src/pages/api/account/delete.ts` and `cancel.ts`, are built from `exemptFromRetentionLock`, and no third route may join them without an argument made at that entry point in `src/lib/api-route.ts`, where the exemption's reason lives. An `account/*` endpoint that hand-writes a prolog — its own `json` copy, its own `locals.user` null-check, its own `createClient` — is a finding. New code never does this: pick one of the two entry points.
- The middleware's retention lookup **fails closed** (a DB error sets `isReadOnly = true`). Any change that turns that into fail-open is a blocker.

### Input validation (major)

- There is no schema-validation library in this project. Request bodies arrive as `unknown` and are narrowed by hand (`asNonEmptyString` in `src/pages/api/cards.ts` is the reference pattern). Reading a field straight off a parsed body without narrowing it — or casting with `as` — is a major finding.
- `await request.json()` must be wrapped in try/catch and answered with 400, not allowed to throw.

### API response shape (major)

- Responses use `{ error: "<snake_case_code>", message: "<human sentence>" }` with the status set explicitly. Established codes: `unauthorized` (401), `bad_request` / `invalid_card` (400), `supabase_unconfigured` (503), `db_error` (500). Introducing a new ad-hoc shape fragments the client; reuse or extend deliberately.
- Never return raw Supabase/Postgres error text to the client — it leaks schema detail. Log it, return a generic message.

### Configuration and secrets (blocker)

- Env vars are declared in `astro.config.mjs` under `env.schema` and read via `astro:env/server`. All are `optional: true`, so **code must survive missing configuration** — `createClient` returns `null` and callers answer 503. A new code path that assumes config is present will crash the Worker in an unconfigured environment.
- A new secret needs: an `envField` entry, an entry in `.env.example` (placeholder only), and a note that the real value goes into Cloudflare and GitHub secrets. Real `SUPABASE_URL` / `SUPABASE_KEY` / `OPENROUTER_API_KEY` values in the diff are a blocker.

### Cloudflare Workers runtime (major)

- The build targets workerd, not Node. Node built-ins (`fs`, `path`, `crypto` in its Node form), long-running timers, and libraries assuming a Node runtime break at deploy time, not at `npm run build`. Flag any new dependency that pulls one in.

### Database migrations (blocker)

- Migrations are forward-only files in `supabase/migrations/` named `<timestamp>_<description>.sql`. Check them against `BACKWARD_COMPATIBILITY.md`: a destructive statement (`drop column`, `drop table`, type narrowing, a new `not null` without a default and a backfill) against a table the deployed app reads is a blocker.
- A migration and the code that depends on it should be able to deploy in that order — the new column must be tolerated by the currently-deployed code.

### Tests (major)

- **CI runs the gate but not the credentialed suites.** `.github/workflows/ci.yml` runs `astro sync` + `typecheck` + `lint` + `build` + `npm test`. It does not run `test:integration` (Supabase credentials) or `test:e2e` (a running app), so when the change touches Supabase behavior or the browser the reviewer must confirm the author ran the relevant extra suite locally.
- Unit/integration specs are colocated (`*.test.ts`, `*.integration.test.ts`); integration specs use the two-user fixture and scoped Supabase mock in `test/integration/`. A change to data-scoping logic with no cross-user integration test is a major finding — that fixture exists precisely to prove isolation.
- E2E specs live in `tests/e2e/` and follow the rules in `tests/e2e/AGENTS.md`: `getByRole`/`getByLabel`/`getByText` before `getByTestId`, never CSS/XPath, never `page.waitForTimeout()`, each test independent with its own setup and cleanup and unique ids. Violations are major — they are the failure modes that make a suite rot.

### Frontend (minor unless it breaks a11y or a hook rule)

- ESLint runs type-aware TS plus React Hooks, React Compiler, Astro, and jsx-a11y rules; a change that only passes because a rule was disabled inline needs a written justification in the PR.
- Interactive UI belongs in React islands under `src/components/`; primitives in `ui/`. Keep pages and layouts as `.astro`.
- Accessible names matter twice here: they are the product's a11y surface _and_ what the E2E locators bind to.

### Documentation and process (minor)

- `context/` is the 10x-workflow source of truth; `context/archive/**` and `context/foundation/archive/**` are immutable. A PR that rewrites archived material is a blocker regardless of intent.
- Roadmap status in `context/foundation/roadmap.md` should move with the work it describes.

## Validation gate

The reviewer's gate is the configured one, run in order and green before sign-off:

`npm run typecheck` → `npm run lint` → `npm run build` → `npm test`

Any non-zero exit is a **blocker** finding, including a failure that predates the PR — if it fails on this branch it will fail for everyone.

Outside the gate, run deliberately when the change warrants it: `npm run test:integration` (needs Supabase credentials) and `npm run test:e2e` (needs the app running).

## Severity guide

| Severity    | Use for                                                                                                                                                                                                                                     | Action                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **blocker** | Cross-user data leak, missing auth or read-only guard, missing RLS on a new table, secret in the diff, destructive migration, failing validation gate, breaking a surface listed in `BACKWARD_COMPATIBILITY.md` without the documented path | Must fix before merge                                              |
| **major**   | Unvalidated input, unhandled failure path, missing test for the actual risk, response-shape drift, Workers-incompatible dependency, E2E anti-pattern                                                                                        | Fix before merge unless explicitly deferred with a follow-up issue |
| **minor**   | Maintainability, naming, duplication, docs drift                                                                                                                                                                                            | Fix now or file a follow-up                                        |
| **nit**     | Preference, style not covered by Prettier/ESLint                                                                                                                                                                                            | Optional                                                           |
