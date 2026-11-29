import { describe, expect, it, vi } from "vitest";
import { resolveRetentionState, retentionLocals } from "../client";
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
