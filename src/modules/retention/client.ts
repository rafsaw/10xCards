import type { SupabaseClient } from "@supabase/supabase-js";
import { RETENTION_WINDOW_DAYS } from "./state";

// Entry point: an account's Retention state, read from a Supabase client the
// caller already has.
//
// The client is a *parameter*, and there is deliberately no second entry point
// that builds one: the only caller is `src/middleware.ts`, which already builds
// a client for authentication on every request. A request-level entry point
// would have that single caller and construct a second client per request.
//
// Public rather than an internal of `lib/` for the same reason
// `dashboard-view/client.ts` is: the deletion-request table carries four
// row-level security policies, and isolation can only be proven against real
// Postgres with a real user-scoped client. The real-DB suite in `tests/` must
// enter the module exactly where middleware does.
//
// `state.ts` owns what Retention *says*; this file owns what it *is* for one
// account, and the two operations that change it — starting a deletion request
// and withdrawing one. Those live here rather than in the two endpoints that
// call them because the rules behind them are Retention's, not HTTP's: how long
// the window lasts, that a repeat request keeps the window it already has, and
// that withdrawing a request that was never made is a no-op. The endpoints are
// left with the status code.

/** The name of the table that records a pending deletion. The one place that knows. */
const DELETION_REQUESTS_TABLE = "account_deletion_requests";

/**
 * Whether an account is under Retention, and — when the answer is not knowable —
 * the fact that it is not knowable.
 *
 * Three variants rather than a boolean because "read-only because a deletion is
 * pending" and "read-only because the lookup failed" are different facts about
 * the account even though they lock it identically. Middleware discards the
 * difference (see `retentionLocals`); the module's tests are what it exists for.
 */
export type RetentionState =
  /** No deletion request: the account is writable. */
  | { kind: "writable" }
  /**
   * A deletion request exists, so the account is read-only and cancellable.
   * Present regardless of whether `retentionUntil` has passed — Retention
   * outlasts its announced date; only the nightly sweep acts on the date.
   *
   * `retentionUntil` is the raw timestamp as stored, unparsed and unformatted
   * (`state.ts` owns how it is said to a user). Never null: the column is
   * `not null`, so a live request always carries a date.
   */
  | { kind: "pending"; retentionUntil: string }
  /**
   * The lookup failed, so Retention is unknown and the account stays read-only.
   * Fail closed: a transient fault must not hand a pending deletion a window to
   * write in. Brief read-only during an outage is the accepted cost.
   */
  | { kind: "unknown" };

/** What a caller holding a Supabase client supplies. */
export interface RetentionLookup {
  /** `null` when `createClient(...)` returned null — Supabase is unconfigured. */
  supabase: SupabaseClient | null;
  /** The signed-in account, or `null` for an anonymous request. */
  userId: string | null;
}

/**
 * Resolve one account's Retention state, from a client the caller owns.
 *
 * Never throws and never rejects: a PostgREST error, a transport failure and an
 * unconfigured Supabase all come back as a variant above.
 */
export async function resolveRetentionState({ supabase, userId }: RetentionLookup): Promise<RetentionState> {
  // No account means nothing to lock: an anonymous request owns no cards and no
  // deletion request, so there is no fail-closed decision to make. Same for an
  // unconfigured Supabase, which cannot have authenticated anyone either.
  if (!supabase || !userId) {
    return { kind: "writable" };
  }

  // A PostgREST error arrives as a result; a transport failure arrives as a
  // rejection. Both mean the same thing here — Retention is unknown — and this
  // entry point's contract is that neither escapes to the caller.
  try {
    const { data: row, error } = await supabase
      .from(DELETION_REQUESTS_TABLE)
      .select("retention_until")
      .eq("user_id", userId)
      .maybeSingle<{ retention_until: string }>();

    if (error) {
      return { kind: "unknown" };
    }

    return row ? { kind: "pending", retentionUntil: row.retention_until } : { kind: "writable" };
  } catch {
    return { kind: "unknown" };
  }
}

/** The two request-local fields a caller writes, as `App.Locals` declares them. */
export interface RetentionLocals {
  isReadOnly: boolean;
  retentionUntil: string | null;
}

/**
 * The Retention state as request-local state, for the middleware edge.
 *
 * Both read-only variants collapse to the same pair here, deliberately: the
 * degraded distinction exists for this module's tests, and `App.Locals` keeps
 * the two fields and types every page and endpoint already reads. Adding a
 * third field would make the module's internal distinction a contract of the
 * request surface (see `BACKWARD_COMPATIBILITY.md`).
 */
export function retentionLocals(state: RetentionState): RetentionLocals {
  return {
    isReadOnly: state.kind !== "writable",
    retentionUntil: state.kind === "pending" ? state.retentionUntil : null,
  };
}

/**
 * Who a lifecycle operation acts on.
 *
 * Both fields are non-null, unlike `RetentionLookup`: a caller that is about to
 * change an account has already refused an anonymous request and an unconfigured
 * Supabase, so there is no "nothing to do" case to model here.
 */
export interface DeletionRequestOwner {
  supabase: SupabaseClient;
  userId: string;
}

/** Starting a deletion request: the owner, plus the clock. */
export interface DeletionRequestStart extends DeletionRequestOwner {
  /**
   * The instant Retention starts, and the one the window is measured from.
   * Required and never defaulted — see `requestAccountDeletion` for why.
   */
  now: Date;
}

/** What asking to delete an account did. */
export type DeletionRequestResult =
  /** The request is new, and Retention runs until `retentionUntil`. */
  | { kind: "created"; retentionUntil: string }
  /** A request was already pending; `retentionUntil` is its UNCHANGED window. */
  | { kind: "already-pending"; retentionUntil: string }
  /** Nothing was started: the write failed, and the account is not under Retention. */
  | { kind: "not-started" }
  /**
   * A request IS pending, but its window could not be read back. A different fact
   * from `not-started`, and the reason this is not a single failure variant: the
   * caller must not tell a user whose deletion is pending that nothing happened.
   */
  | { kind: "window-unreadable" };

/**
 * Start Retention for one account, or report the window it is already under.
 *
 * The window is `RETENTION_WINDOW_DAYS` from `now`, which is the module's single
 * statement of how long Retention lasts. `now` is read twice here — it is the
 * instant the window is measured from and the `requested_at` that is stored — and
 * it is a required parameter that is never defaulted, so that no caller and no
 * test can fall back to the system clock and compare a promised window against a
 * moving date.
 *
 * Never throws and never rejects: a PostgREST error and a transport failure both
 * come back as a variant above. No status code and no `Response` crosses this
 * seam — the caller maps the variant onto HTTP, which is what keeps "a repeat
 * request is not an error" a fact about Retention rather than about a route.
 */
export async function requestAccountDeletion({
  supabase,
  userId,
  now,
}: DeletionRequestStart): Promise<DeletionRequestResult> {
  const retentionUntil = new Date(now.getTime() + RETENTION_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

  // A PostgREST error arrives as a result and a transport failure as a rejection,
  // and neither escapes this entry point. `readPendingWindow` below never throws,
  // so the outer catch cannot swallow a failure that belongs to it.
  try {
    const { data, error } = await supabase
      .from(DELETION_REQUESTS_TABLE)
      .insert({ user_id: userId, requested_at: now.toISOString(), retention_until: retentionUntil })
      .select("retention_until")
      .single<{ retention_until: string }>();

    if (error) {
      // Postgres 23505 on the `user_id` primary key is what a repeat request looks
      // like, and the only error this operation treats as an outcome rather than a
      // failure. An insert-or-select rather than an upsert, deliberately: an upsert
      // would move the window on every re-request, taking back days the user was
      // already promised. Read the existing window instead; never rewrite it.
      if (error.code === "23505") {
        return await readPendingWindow(supabase, userId);
      }
      return { kind: "not-started" };
    }

    return { kind: "created", retentionUntil: data.retention_until };
  } catch {
    return { kind: "not-started" };
  }
}

/** The window of a request that already exists, read back by primary key. */
async function readPendingWindow(supabase: SupabaseClient, userId: string): Promise<DeletionRequestResult> {
  try {
    const { data, error } = await supabase
      .from(DELETION_REQUESTS_TABLE)
      .select("retention_until")
      .eq("user_id", userId)
      .single<{ retention_until: string }>();

    if (error) {
      return { kind: "window-unreadable" };
    }

    return { kind: "already-pending", retentionUntil: data.retention_until };
  } catch {
    return { kind: "window-unreadable" };
  }
}

/** What withdrawing a deletion request did. */
export type DeletionWithdrawalResult =
  /**
   * There is no deletion request for this account any more. Also the answer when
   * there was none to begin with: withdrawing a request that does not exist is a
   * no-op, not a failure, because the user asked for an outcome and already has
   * it. The delete matches zero rows and PostgREST calls that success.
   */
  | { kind: "withdrawn" }
  /** The delete failed, so the account may still be under Retention. */
  | { kind: "failed" };

/**
 * Withdraw an account's deletion request, ending Retention.
 *
 * Idempotent (see `withdrawn` above) and never throws or rejects, for the same
 * reason as the operations above: the caller maps the variant onto HTTP.
 *
 * No clock: withdrawal does not consult the date. A request is withdrawable for
 * as long as its row exists, even past the window it announced — only the
 * nightly sweep reads `retention_until`.
 */
export async function withdrawAccountDeletion({
  supabase,
  userId,
}: DeletionRequestOwner): Promise<DeletionWithdrawalResult> {
  try {
    // Scoped to the owner here and enforced by `_delete_own` in Postgres: the
    // filter is the intent, row-level security is the guarantee.
    const { error } = await supabase.from(DELETION_REQUESTS_TABLE).delete().eq("user_id", userId);

    return error ? { kind: "failed" } : { kind: "withdrawn" };
  } catch {
    return { kind: "failed" };
  }
}
