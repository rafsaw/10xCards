import type { SupabaseClient } from "@supabase/supabase-js";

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
// account.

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
