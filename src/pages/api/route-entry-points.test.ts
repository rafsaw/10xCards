import { readdirSync } from "node:fs";
import { posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { routeEntryPointKind } from "@/lib/api-route";

/**
 * The route entry point sweep.
 *
 * `retention-write-lock.test.ts` proves that the handlers *in its table* refuse to write
 * and mutate nothing while the account is in Retention. What it cannot prove is that the
 * table is complete: a new mutating endpoint that forgets the write-lock is also an
 * endpoint nobody adds to the table, and the two omissions hide each other. That is the
 * failure mode the old hand-pasted prolog shipped for six endpoints.
 *
 * This file asserts the property instead, over every endpoint it finds by walking
 * `src/pages/api/`: each exported HTTP method handler must have come from one of the two
 * route entry points in `@/lib/api-route` — `lockedDuringRetention` (the default for
 * anything that mutates) or `exemptFromRetentionLock` (only the lifecycle routes that let
 * a user escape Retention). Nothing here says *which* of the two an endpoint picked; the
 * choice is the endpoint's to declare. The sweep only refuses the third option, which is
 * "neither, because I wrote my own prolog and forgot a step".
 *
 * Why a runtime check and not a regex over source text: `routeEntryPointKind` reads a
 * non-enumerable mark that only the prolog can apply, so a wrapped export and a file that
 * merely *mentions* `lockedDuringRetention` are distinguishable here and are not
 * distinguishable in the source text. This is also why the sweep has to `import()` the
 * endpoint module, and therefore why it lives under `src/pages/api/` — the
 * `api-not-imported-by-client` dependency-cruiser rule forbids anything outside that
 * prefix from importing it (`npm run lint:boundaries`).
 *
 * Endpoint vs test file: the walk sees both, because the endpoint tests are co-located.
 * A test file is identified by `.test.` in its name — the same `*.test.*` carve-out
 * `colour-sweep.test.ts` makes, and the convention `vitest.config.ts` itself matches on.
 * Everything else under `src/pages/api/` is served as a route, so everything else is in
 * scope by default: a file is swept unless it is a test or is named in EXEMPT below.
 *
 * Source: issue #96 (R4 retention write-lock, made structural).
 */

const API_DIR = fileURLToPath(new URL(".", import.meta.url));

/**
 * The auth endpoints, which are deliberately not built from a route entry point.
 *
 * They are not shaped like the endpoints the prolog was factored out of: they have no
 * `locals.user` null-check to absorb (signing in is what you do when you have no user),
 * they return redirects rather than JSON refusals, and they share no response helper. A
 * write-lock on them would also be wrong — they must keep working while an account is in
 * Retention, for the same reason the lifecycle routes do. Wrapping them would mean
 * inventing a third entry point for three files, so they are named here instead, where
 * the exemption is as reviewable as the list is short.
 */
const EXEMPT = new Set<string>(["auth/signin.ts", "auth/signup.ts", "auth/signout.ts"]);

/** The method names Astro will serve from a route module (`ALL` is its catch-all). */
const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "ALL"] as const;

/** Which HTTP methods a route module would have Astro serve. */
function servedMethods(route: Record<string, unknown>): string[] {
  return HTTP_METHODS.filter((method) => route[method] !== undefined);
}

/**
 * The sweep's verdict on one route module: the methods it serves that did NOT come
 * from a route entry point. Empty means the module passes.
 *
 * A function rather than two lines inside the walk, so that the negative case below
 * exercises the same discovery and the same predicate the real endpoint files are
 * judged by, instead of a copy of them that could pass while this one rots.
 */
function unwrappedMethods(route: Record<string, unknown>): string[] {
  return servedMethods(route).filter((method) => routeEntryPointKind(route[method]) === null);
}

/** Recursively collect every file path under `dir`, api-relative and posix-separated. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = posix.join(dir.split(sep).join(posix.sep), entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const ENDPOINTS: [name: string, specifier: string][] = walk(API_DIR)
  .map((file) => relative(API_DIR, file).split(sep).join(posix.sep))
  .filter((name) => name.endsWith(".ts") && !name.includes(".test.") && !EXEMPT.has(name))
  .sort()
  .map((name) => [name, `./${name}`]);

describe("every endpoint under src/pages/api is built from a route entry point", () => {
  it("finds endpoints to sweep at all", () => {
    // Without this, a broken walk would make every assertion below vacuously true.
    expect(ENDPOINTS.length).toBeGreaterThan(5);
  });

  it("rejects a bare handler that was never wrapped", () => {
    // The guard on the guard. Every case above is a pass, so a `routeEntryPointKind`
    // or a `servedMethods` that regressed to always-pass would leave the whole sweep
    // green and vacuous. This is the one case that must come back as a refusal, and it
    // goes through the same two functions the walk uses. Declared inline rather than as
    // a fixture file: anything under `src/pages/api/` is served as a real route.
    const bareRoute: Record<string, unknown> = { POST: () => Promise.resolve(new Response(null, { status: 204 })) };

    expect(servedMethods(bareRoute)).toEqual(["POST"]);
    expect(unwrappedMethods(bareRoute)).toEqual(["POST"]);
  });

  it.each(ENDPOINTS)("%s exports only handlers built from a route entry point", async (name, specifier) => {
    const route = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;

    // An endpoint module that serves no HTTP method is either misnamed or renamed its
    // export, and would be swept vacuously.
    expect(servedMethods(route), `${name} exports no HTTP method handler — is it an endpoint?`).not.toEqual([]);

    const unwrapped = unwrappedMethods(route);
    expect(
      unwrapped,
      `${name} exports ${unwrapped.join(", ")} without a route entry point. Wrap the handler in ` +
        `lockedDuringRetention() (the default for anything that mutates) or exemptFromRetentionLock() ` +
        `from @/lib/api-route, or — if it genuinely must not be wrapped — name it in EXEMPT in ` +
        `src/pages/api/route-entry-points.test.ts with the reason.`,
    ).toEqual([]);
  });
});
