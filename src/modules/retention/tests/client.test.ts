import { describe, expect, it, vi } from "vitest";
import { requestAccountDeletion, resolveRetentionState, retentionLocals, withdrawAccountDeletion } from "../client";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The Retention module's database-facing entry point, hermetically.
 *
 * The client is a parameter of this entry point, so no factory needs mocking: a
 * recording fake stands in for Postgres and records the chain it was asked for.
 * The fake follows the technique in `src/pages/api/retention-write-lock.test.ts`
 * (chainable builder, awaitable tail) with the one addition that entry point
 * needs — `maybeSingle`, which resolves to whatever row or error the case asks
 * for.
 *
 * What only a real database can answer — that the row really is invisible across
 * users — is in `client.integration.test.ts`.
 */

/** A PostgREST single-row result, as the lifecycle chains resolve it. */
interface PostgrestResult {
  data: { retention_until: string } | null;
  error: { code?: string; message: string } | null;
}

interface MaybeSingleResult {
  data: { retention_until: string } | null;
  error: { message: string } | null;
}

/** A recording fake whose `maybeSingle()` resolves to a chosen result. */
function recordingClient(result: MaybeSingleResult | (() => never)) {
  const calls: { from: string[]; select: string[]; eq: [string, unknown][] } = { from: [], select: [], eq: [] };

  const chain: Record<string, unknown> = {};
  chain.select = vi.fn((columns: string) => {
    calls.select.push(columns);
    return chain;
  });
  chain.eq = vi.fn((column: string, value: unknown) => {
    calls.eq.push([column, value]);
    return chain;
  });
  chain.maybeSingle = vi.fn(() => {
    if (typeof result === "function") {
      return result();
    }
    return Promise.resolve(result);
  });

  const client = {
    from: vi.fn((table: string) => {
      calls.from.push(table);
      return chain;
    }),
  };

  return { client: client as unknown as SupabaseClient, calls };
}

describe("resolveRetentionState", () => {
  it("reports a pending deletion with the date it announced", async () => {
    const { client, calls } = recordingClient({ data: { retention_until: "2026-06-02T12:00:00.000Z" }, error: null });

    const state = await resolveRetentionState({ supabase: client, userId: "user-a" });

    expect(state).toEqual({ kind: "pending", retentionUntil: "2026-06-02T12:00:00.000Z" });
    // The lookup is scoped to the one account asked about, by primary key.
    expect(calls.from).toEqual(["account_deletion_requests"]);
    expect(calls.eq).toEqual([["user_id", "user-a"]]);
  });

  it("stays read-only when the lookup fails, and says the state is unknown", async () => {
    // Fail closed. A transient DB fault must not hand a pending deletion a write
    // window, so the account is locked without claiming a deletion is pending.
    const { client } = recordingClient({ data: null, error: { message: "connection reset" } });

    expect(await resolveRetentionState({ supabase: client, userId: "user-a" })).toEqual({ kind: "unknown" });
  });

  it("does not reject when the query throws, and still fails closed", async () => {
    const { client } = recordingClient(() => {
      throw new Error("network down");
    });

    await expect(resolveRetentionState({ supabase: client, userId: "user-a" })).resolves.toEqual({ kind: "unknown" });
  });

  it("reports a writable account when there is no deletion request", async () => {
    const { client } = recordingClient({ data: null, error: null });

    expect(await resolveRetentionState({ supabase: client, userId: "user-a" })).toEqual({ kind: "writable" });
  });

  it("keeps the account pending after the date it announced has passed", async () => {
    // The invariant: Retention outlasts its announced date. A row whose
    // retention_until is in the past still means pending-and-cancellable — only
    // the nightly sweep acts on the date. Nothing here compares it to a clock.
    const { client } = recordingClient({ data: { retention_until: "2020-01-01T00:00:00.000Z" }, error: null });

    expect(await resolveRetentionState({ supabase: client, userId: "user-a" })).toEqual({
      kind: "pending",
      retentionUntil: "2020-01-01T00:00:00.000Z",
    });
  });

  it("asks the database nothing for an anonymous request or an unconfigured Supabase", async () => {
    const { client, calls } = recordingClient({ data: null, error: null });

    expect(await resolveRetentionState({ supabase: client, userId: null })).toEqual({ kind: "writable" });
    expect(await resolveRetentionState({ supabase: null, userId: "user-a" })).toEqual({ kind: "writable" });
    expect(calls.from).toEqual([]);
  });
});

describe("retentionLocals", () => {
  it("locks the account for both read-only states and discards which one it was", () => {
    // The degraded distinction is deliberately dropped at this edge: App.Locals
    // keeps its two fields, so a page or endpoint reading them is untouched.
    expect(retentionLocals({ kind: "pending", retentionUntil: "2026-06-02T12:00:00.000Z" })).toEqual({
      isReadOnly: true,
      retentionUntil: "2026-06-02T12:00:00.000Z",
    });
    expect(retentionLocals({ kind: "unknown" })).toEqual({ isReadOnly: true, retentionUntil: null });
  });

  it("leaves a writable account unlocked with no date", () => {
    expect(retentionLocals({ kind: "writable" })).toEqual({ isReadOnly: false, retentionUntil: null });
  });
});

/**
 * A recording fake for the lifecycle operations.
 *
 * The chains those operations ask for are not the one `resolveRetentionState`
 * asks for — an insert with a returning select, a follow-up select, and a bare
 * delete whose tail is awaited directly — so this fake is separate rather than a
 * widening of the one above. It records the table, the inserted row and the
 * filters, and resolves whichever tail the case under test cares about.
 */
function lifecycleClient(results: {
  insert?: PostgrestResult | (() => never);
  select?: PostgrestResult;
  remove?: { error: { message: string } | null };
}) {
  const calls = {
    from: [] as string[],
    inserted: [] as Record<string, unknown>[],
    eq: [] as [string, unknown][],
    deletes: 0,
  };

  function tail(resolved: unknown): Record<string, unknown> {
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn((column: string, value: unknown) => {
      calls.eq.push([column, value]);
      return chain;
    });
    chain.single = vi.fn(() => Promise.resolve(resolved));
    chain.then = (onFulfilled: (value: unknown) => unknown) => Promise.resolve(resolved).then(onFulfilled);
    return chain;
  }

  const table = {
    insert: vi.fn((row: Record<string, unknown>) => {
      calls.inserted.push(row);
      if (typeof results.insert === "function") {
        results.insert();
      }
      return tail(results.insert ?? { data: null, error: null });
    }),
    select: vi.fn(() => tail(results.select ?? { data: null, error: null })),
    delete: vi.fn(() => {
      calls.deletes++;
      return tail(results.remove ?? { error: null });
    }),
  };

  const client = {
    from: vi.fn((table_: string) => {
      calls.from.push(table_);
      return table;
    }),
  };

  return { client: client as unknown as SupabaseClient, calls };
}

describe("requestAccountDeletion", () => {
  it("opens a window RETENTION_WINDOW_DAYS after the clock it was given", async () => {
    // The arithmetic, against an injected clock — the window is measured from
    // `now`, and the row records both ends of it.
    const now = new Date("2026-03-01T08:30:00.000Z");
    const { client, calls } = lifecycleClient({
      insert: { data: { retention_until: "2026-03-31T08:30:00.000Z" }, error: null },
    });

    const result = await requestAccountDeletion({ supabase: client, userId: "user-a", now });

    expect(result).toEqual({ kind: "created", retentionUntil: "2026-03-31T08:30:00.000Z" });
    expect(calls.from).toEqual(["account_deletion_requests"]);
    // 30 days after 2026-03-01T08:30Z, worked out independently of the code: March
    // has 31 days, so the window lands on the 31st at the same time of day.
    expect(calls.inserted).toEqual([
      {
        user_id: "user-a",
        requested_at: "2026-03-01T08:30:00.000Z",
        retention_until: "2026-03-31T08:30:00.000Z",
      },
    ]);
  });

  it("returns the window a pending request already has, and does not extend it", async () => {
    // The promise a user must not lose by repeating themselves. The existing
    // window was opened a week before the clock below, so an extension would be
    // visible: it would read 2026-03-31, the date a fresh request would get.
    const existingWindow = "2026-03-24T08:30:00.000Z";
    const { client, calls } = lifecycleClient({
      insert: { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } },
      select: { data: { retention_until: existingWindow }, error: null },
    });

    const result = await requestAccountDeletion({
      supabase: client,
      userId: "user-a",
      now: new Date("2026-03-01T08:30:00.000Z"),
    });

    expect(result).toEqual({ kind: "already-pending", retentionUntil: existingWindow });
    // Read back by primary key, and nothing was written a second time.
    expect(calls.eq).toEqual([["user_id", "user-a"]]);
    expect(calls.inserted).toHaveLength(1);
  });

  it("reports that nothing was started when the insert fails for any other reason", async () => {
    const { client } = lifecycleClient({ insert: { data: null, error: { message: "connection reset" } } });

    expect(
      await requestAccountDeletion({ supabase: client, userId: "user-a", now: new Date("2026-03-01T08:30:00.000Z") }),
    ).toEqual({ kind: "not-started" });
  });

  it("reports the window unreadable when a request exists but reading it back fails", async () => {
    // Distinct from `not-started`: a request IS pending, so the caller must not
    // tell the user that nothing happened. Only the window is missing.
    const { client } = lifecycleClient({
      insert: { data: null, error: { code: "23505", message: "duplicate key" } },
      select: { data: null, error: { message: "connection reset" } },
    });

    expect(
      await requestAccountDeletion({ supabase: client, userId: "user-a", now: new Date("2026-03-01T08:30:00.000Z") }),
    ).toEqual({ kind: "window-unreadable" });
  });

  it("does not reject when the query throws", async () => {
    const { client } = lifecycleClient({
      insert: () => {
        throw new Error("network down");
      },
    });

    await expect(
      requestAccountDeletion({ supabase: client, userId: "user-a", now: new Date("2026-03-01T08:30:00.000Z") }),
    ).resolves.toEqual({ kind: "not-started" });
  });
});

describe("withdrawAccountDeletion", () => {
  it("deletes the account's own request row and reports it withdrawn", async () => {
    const { client, calls } = lifecycleClient({ remove: { error: null } });

    expect(await withdrawAccountDeletion({ supabase: client, userId: "user-a" })).toEqual({ kind: "withdrawn" });
    expect(calls.from).toEqual(["account_deletion_requests"]);
    expect(calls.deletes).toBe(1);
    // Scoped to the one account, which is what row-level security then enforces.
    expect(calls.eq).toEqual([["user_id", "user-a"]]);
  });

  it("is harmless when there is no request to withdraw", async () => {
    // Deleting zero rows is not an error in PostgREST, and withdrawing a request
    // that does not exist must stay a no-op the caller can answer "ok" to —
    // idempotency as a property rather than a hope.
    const { client } = lifecycleClient({ remove: { error: null } });

    expect(await withdrawAccountDeletion({ supabase: client, userId: "nobody" })).toEqual({ kind: "withdrawn" });
    expect(await withdrawAccountDeletion({ supabase: client, userId: "nobody" })).toEqual({ kind: "withdrawn" });
  });

  it("reports a failure when the delete errors, and does not reject", async () => {
    const failing = lifecycleClient({ remove: { error: { message: "connection reset" } } });
    expect(await withdrawAccountDeletion({ supabase: failing.client, userId: "user-a" })).toEqual({ kind: "failed" });

    const throwing = {
      from: () => ({
        delete: () => {
          throw new Error("network down");
        },
      }),
    } as unknown as SupabaseClient;
    await expect(withdrawAccountDeletion({ supabase: throwing, userId: "user-a" })).resolves.toEqual({
      kind: "failed",
    });
  });
});
