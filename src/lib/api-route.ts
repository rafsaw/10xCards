import type { APIContext, APIRoute } from "astro";
import { createClient } from "@/lib/supabase";
import { writeLockRefusal } from "@/modules/retention/state";

// The prolog of a mutating endpoint, in two named forms, plus the one response
// helper every endpoint body uses.
//
// Before this file each mutating handler opened with the same twelve lines: the
// `locals.user` null-check and its 401, the Retention write-lock couplet, the
// `createClient` call and its 503 — and its own byte-identical copy of `json`.
// Seven files held that copy, six handlers held that couplet, and the only thing
// that caught a forgotten couplet was a hand-maintained table in a test. There is
// now nothing to paste: an endpoint picks `lockedDuringRetention` or
// `exemptFromRetentionLock`, and the choice IS the declaration.
//
// Why `src/lib/` and not a module: this is not a feature with behaviour behind it,
// it is the shared edge every endpoint crosses — it composes `@/lib/supabase` and
// the Retention module's decision and owns no rule of its own.
//
// Body parsing is deliberately NOT absorbed. `cards/[id]` DELETE has no body at
// all, and `cards/[id]` PATCH checks its route parameter before parsing; leaving
// parsing in the handler keeps that ordering where a reader can see it.

/** The one response helper. Every endpoint body returns through this. */
export function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The signed-in user, as the prolog has already proven it exists. */
type AuthenticatedUser = NonNullable<App.Locals["user"]>;

/** A Supabase client, as the prolog has already proven it was configured. */
type ConfiguredClient = NonNullable<ReturnType<typeof createClient>>;

/**
 * What an endpoint writes once the prolog has run.
 *
 * Positional arguments, matching the single positional argument the framework
 * passes a route and the way every endpoint test invokes one. The user and the
 * client are both known to exist, so a handler writes no null-checks of its own;
 * `context` still carries the request, the cookies and the route parameters.
 */
export type RouteHandler = (
  user: AuthenticatedUser,
  supabase: ConfiguredClient,
  context: APIContext,
) => Promise<Response>;

/**
 * What an endpoint writes when it has to build its own database client.
 *
 * Same prolog minus the client: the user is known to exist, and the handler is
 * handed the context so it can call `createClient` itself at the point it needs
 * one. Exactly one endpoint uses this (`src/pages/api/generations.ts`, which
 * states why).
 */
export type ClientlessRouteHandler = (user: AuthenticatedUser, context: APIContext) => Promise<Response>;

/**
 * An endpoint that must refuse to write while the account is in Retention.
 *
 * The default for anything that mutates. Absorbs the user null-check and its 401,
 * the Retention write-lock and its 403, the client construction and its 503 — in
 * that order, so the lock is applied before a client is ever built.
 */
export function lockedDuringRetention(handler: RouteHandler): APIRoute;
/**
 * The same entry point for a handler that builds its own database client: it
 * surrenders the user null-check and the write-lock like every other locked
 * endpoint, and only the client step stays in the handler. Why the one endpoint
 * that uses this needs it is written at the top of `src/pages/api/generations.ts`.
 *
 * Opting out is an argument rather than a third exported name, so this stays one
 * entry point with one declared meaning: `routeEntryPointKind` still answers
 * `"locked"`.
 */
export function lockedDuringRetention(handler: ClientlessRouteHandler, options: { buildsOwnClient: true }): APIRoute;
export function lockedDuringRetention(
  handler: RouteHandler | ClientlessRouteHandler,
  options?: { buildsOwnClient: true },
): APIRoute {
  const dispatch = options?.buildsOwnClient ? (handler as ClientlessRouteHandler) : withClient(handler as RouteHandler);
  return prolog(dispatch, { applyWriteLock: true });
}

/**
 * An endpoint that must keep working while the account is in Retention.
 *
 * Only for the lifecycle routes that let a user escape Retention: refusing them
 * would trap the user in a decision they regret. Choosing this name is the
 * declaration — the exemption used to be the *absence* of two lines plus a comment
 * asking the next person not to add them, which made a deliberate exemption and an
 * oversight identical in the code. It still refuses an unauthenticated request and
 * an unconfigured database; the write-lock is the only step it drops.
 */
export function exemptFromRetentionLock(handler: RouteHandler): APIRoute {
  return prolog(withClient(handler), { applyWriteLock: false });
}

/** Which entry point produced a handler. */
export type RouteEntryPointKind = "locked" | "exempt";

/**
 * A mark the prolog leaves on the handler it produced, so that "this endpoint was
 * built from a route entry point" is a runtime fact rather than a shape in the
 * source text. Private and non-enumerable: nothing may brand a handler by hand, and
 * the mark must not show up as a property of the module's exports.
 */
const ENTRY_POINT = Symbol("routeEntryPoint");

/**
 * Which entry point produced this handler, or `null` for anything that did not come
 * from one — an unwrapped export, or a value that is not a handler at all.
 *
 * Public for the sweep that imports every endpoint module and requires each exported
 * handler to have come from here, with a short exemption list for the auth routes.
 * A regex over source text could not tell a wrapped export from a mention of one.
 */
export function routeEntryPointKind(handler: unknown): RouteEntryPointKind | null {
  if (typeof handler !== "function") return null;
  const mark = (handler as { [ENTRY_POINT]?: RouteEntryPointKind })[ENTRY_POINT];
  return mark ?? null;
}

/** The client step: build it, refuse with the 503 if unconfigured, then hand it over. */
function withClient(handler: RouteHandler): ClientlessRouteHandler {
  return (user, context) => {
    const supabase = createClient(context.request.headers, context.cookies);
    if (!supabase) {
      return Promise.resolve(json({ error: "supabase_unconfigured", message: "Database is not configured." }, 503));
    }

    return handler(user, supabase, context);
  };
}

function prolog(dispatch: ClientlessRouteHandler, opts: { applyWriteLock: boolean }): APIRoute {
  const route: APIRoute = async (context) => {
    const user = context.locals.user;
    if (!user) {
      return json({ error: "unauthorized", message: "Login required." }, 401);
    }

    if (opts.applyWriteLock) {
      const refusal = writeLockRefusal(context.locals.isReadOnly);
      if (refusal) return json(refusal, 403);
    }

    return dispatch(user, context);
  };

  Object.defineProperty(route, ENTRY_POINT, {
    value: opts.applyWriteLock ? "locked" : "exempt",
    enumerable: false,
  });
  return route;
}
