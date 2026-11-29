import type { APIContext } from "astro";
import { describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase";
import {
  exemptFromRetentionLock,
  json,
  lockedDuringRetention,
  routeEntryPointKind,
  type RouteHandler,
} from "@/lib/api-route";

vi.mock("@/lib/supabase", () => ({ createClient: vi.fn() }));

type SupabaseClientType = NonNullable<ReturnType<typeof createClient>>;

/** A stand-in for the client: the prolog only ever checks it for null. */
const fakeClient = { from: vi.fn() } as unknown as SupabaseClientType;

/** A hand-built context, exactly as every endpoint test builds one. */
function ctx(opts: { user?: { id: string } | null; isReadOnly?: boolean } = {}): APIContext {
  const locals = {
    user: opts.user === undefined ? { id: "u1" } : opts.user,
    isReadOnly: opts.isReadOnly ?? false,
    retentionUntil: null,
  };
  const request = new Request("http://test/api/route", { method: "POST" });
  return { request, locals, cookies: {}, params: {} } as unknown as APIContext;
}

describe("json", () => {
  it("serialises the body and declares JSON", async () => {
    const res = json({ error: "nope" }, 400);

    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.json()).toEqual({ error: "nope" });
  });
});

describe("lockedDuringRetention", () => {
  it("refuses an unauthenticated request with 401 and never reaches the handler", async () => {
    const handler = vi.fn();
    vi.mocked(createClient).mockReturnValue(fakeClient);

    const res = await lockedDuringRetention(handler)(ctx({ user: null }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized", message: "Login required." });
    expect(handler).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses a locked account with the Retention 403 before any client is built", async () => {
    const handler = vi.fn();
    vi.mocked(createClient).mockReturnValue(fakeClient);

    const res = await lockedDuringRetention(handler)(ctx({ isReadOnly: true }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "account_read_only",
      message: "Your account is pending deletion and is read-only. Cancel the deletion to make changes.",
    });
    expect(handler).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses with 503 when the database is unconfigured", async () => {
    const handler = vi.fn();
    vi.mocked(createClient).mockReturnValue(null);

    const res = await lockedDuringRetention(handler)(ctx());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "supabase_unconfigured", message: "Database is not configured." });
    expect(handler).not.toHaveBeenCalled();
  });

  it("hands the handler the user, the client and the context, positionally, and returns its response", async () => {
    vi.mocked(createClient).mockReturnValue(fakeClient);
    const context = ctx();
    const handler = vi.fn(() => Promise.resolve(json({ ok: true }, 201)));

    const res = await lockedDuringRetention(handler)(context);

    expect(handler).toHaveBeenCalledWith({ id: "u1" }, fakeClient, context);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("builds the client from the request headers and the cookies", async () => {
    vi.mocked(createClient).mockReturnValue(fakeClient);
    const context = ctx();

    await lockedDuringRetention(() => Promise.resolve(json({}, 200)))(context);

    expect(createClient).toHaveBeenCalledWith(context.request.headers, context.cookies);
  });
});

describe("lockedDuringRetention, for an endpoint that builds its own client", () => {
  it("hands the handler the user and the context and builds no client of its own", async () => {
    vi.mocked(createClient).mockReturnValue(fakeClient);
    const context = ctx();
    const handler = vi.fn(() => Promise.resolve(json({ ok: true }, 200)));

    const res = await lockedDuringRetention(handler, { buildsOwnClient: true })(context);

    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledWith({ id: "u1" }, context);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("still refuses an unauthenticated request and a locked account, with the same bodies", async () => {
    const handler = vi.fn();

    const unauthenticated = await lockedDuringRetention(handler, { buildsOwnClient: true })(ctx({ user: null }));
    const locked = await lockedDuringRetention(handler, { buildsOwnClient: true })(ctx({ isReadOnly: true }));

    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: "unauthorized", message: "Login required." });
    expect(locked.status).toBe(403);
    expect(await locked.json()).toEqual({
      error: "account_read_only",
      message: "Your account is pending deletion and is read-only. Cancel the deletion to make changes.",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("is still the locked entry point as far as the sweep can tell", () => {
    const route = lockedDuringRetention(() => Promise.resolve(json({}, 200)), { buildsOwnClient: true });

    expect(routeEntryPointKind(route)).toBe("locked");
  });
});

describe("exemptFromRetentionLock", () => {
  it("lets a locked account through to the handler, which is the whole point of the name", async () => {
    vi.mocked(createClient).mockReturnValue(fakeClient);
    const context = ctx({ isReadOnly: true });
    const handler = vi.fn(() => Promise.resolve(json({ ok: true }, 200)));

    const res = await exemptFromRetentionLock(handler)(context);

    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledWith({ id: "u1" }, fakeClient, context);
  });

  it("still refuses an unauthenticated request and an unconfigured database", async () => {
    const handler = vi.fn();
    vi.mocked(createClient).mockReturnValue(fakeClient);
    const unauthenticated = await exemptFromRetentionLock(handler)(ctx({ user: null }));

    vi.mocked(createClient).mockReturnValue(null);
    const unconfigured = await exemptFromRetentionLock(handler)(ctx());

    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: "unauthorized", message: "Login required." });
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({
      error: "supabase_unconfigured",
      message: "Database is not configured.",
    });
    expect(handler).not.toHaveBeenCalled();
  });
});

// #104's sweep enumerates the endpoint files itself and asks every exported handler
// which entry point produced it, so that detection stops depending on anyone
// remembering to extend a table. It reads a runtime property of the imported
// handler, through this accessor, and never a regex over source text.
describe("routeEntryPointKind", () => {
  it("names which entry point produced a handler, and nothing for a bare one", () => {
    const handler: RouteHandler = () => Promise.resolve(json({}, 200));

    expect(routeEntryPointKind(lockedDuringRetention(handler))).toBe("locked");
    expect(routeEntryPointKind(exemptFromRetentionLock(handler))).toBe("exempt");
    expect(routeEntryPointKind(handler)).toBeNull();
    expect(routeEntryPointKind(undefined)).toBeNull();
  });

  it("marks the handler without widening what it looks like to the framework", () => {
    const route = lockedDuringRetention(() => Promise.resolve(json({}, 200)));

    expect(typeof route).toBe("function");
    expect(Object.keys(route)).toEqual([]);
  });
});
