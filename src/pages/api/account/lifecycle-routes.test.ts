import type { APIContext, APIRoute } from "astro";
import { afterEach, describe, expect, it, vi } from "vitest";

// The two deletion-lifecycle endpoints, at the seam the framework uses: their
// exported POST, driven with a hand-built context.
//
// What this pins is the *prolog*, which both endpoints surrendered to
// `exemptFromRetentionLock`: the 401 for a request with no user and the 503 for an
// unconfigured database must survive that move unchanged, and the exemption from the
// Retention write-lock must be a property of the handler rather than the absence of
// two lines. `retention-write-lock.test.ts` already proves the consequence of the
// exemption (neither route answers 403 while the account is read-only); this file
// proves these two routes were built from the entry point whose NAME declares it, so
// an endpoint that merely happens to omit the lock cannot pass for a deliberate one.
//
// Mocking policy (sets §6.2): the DB client factory is the one sanctioned internal
// mock; astro:env/server is mocked as a framework config edge.

vi.mock("@/lib/supabase", () => ({ createClient: vi.fn() }));

vi.mock("astro:env/server", () => ({
  OPENROUTER_API_KEY: "test-openrouter-key",
  OPENROUTER_MODEL: "test/model",
  SUPABASE_URL: "https://test.supabase.co",
  SUPABASE_KEY: "test-supabase-key",
}));

import { routeEntryPointKind } from "@/lib/api-route";
import { createClient } from "@/lib/supabase";
import { POST as cancelPost } from "@/pages/api/account/cancel";
import { POST as deletePost } from "@/pages/api/account/delete";

const lifecycleRoutes: { name: string; handler: APIRoute }[] = [
  { name: "account/cancel POST", handler: cancelPost },
  { name: "account/delete POST", handler: deletePost },
];

/** A context whose locals carry no user — the unauthenticated case. */
function ctx(opts: { user: { id: string } | null }): APIContext {
  const request = new Request("http://test/api/account/route", { method: "POST" });
  const locals = { user: opts.user, isReadOnly: true, retentionUntil: null };
  return { request, locals, cookies: {}, params: {} } as unknown as APIContext;
}

async function errorOf(res: Response): Promise<string | undefined> {
  return ((await res.json()) as { error?: string }).error;
}

afterEach(() => {
  vi.mocked(createClient).mockReset();
});

describe("the deletion-lifecycle endpoints keep the shared prolog's refusals", () => {
  it.each(lifecycleRoutes)("$name answers 401 unauthorized when there is no user", async ({ handler }) => {
    const res = await handler(ctx({ user: null }));

    expect(res.status).toBe(401);
    expect(await errorOf(res)).toBe("unauthorized");
    // Refused before a client was ever asked for.
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each(lifecycleRoutes)("$name answers 503 when the database is unconfigured", async ({ handler }) => {
    vi.mocked(createClient).mockReturnValue(null);

    const res = await handler(ctx({ user: { id: "u1" } }));

    expect(res.status).toBe(503);
    expect(await errorOf(res)).toBe("supabase_unconfigured");
  });
});

describe("the deletion-lifecycle endpoints declare their exemption by construction", () => {
  it.each(lifecycleRoutes)("$name was built from the exempt route entry point", ({ handler }) => {
    expect(routeEntryPointKind(handler)).toBe("exempt");
  });
});
