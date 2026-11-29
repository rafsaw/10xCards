import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTwoUsers, type TwoUserFixture } from "../../../../test/integration/two-user-fixture";
import { resolveRetentionState, withdrawAccountDeletion, type RetentionState } from "../client";

// `resolveRetentionState` against real Postgres and real RLS.
//
// The hermetic suite (client.test.ts) pins the chain this module asks for. It
// cannot tell whether that chain means what it is supposed to mean: that a
// primary-key lookup on `account_deletion_requests` really returns at most one
// row, that the four row-level security policies on that table really scope it to
// its owner, and — the load-bearing one — that one account's pending deletion is
// invisible to and untouchable by another. The table has four policies and, until
// this file, no test of any of them. Only a real database answers that, so this
// suite hands each user's REAL scoped client straight to the module.
//
// No `createClient` mock is needed: the client is a parameter of this entry
// point, which is why the seam is public rather than an internal of `lib/`. The
// test enters exactly where `src/middleware.ts` enters, one `createClient` call
// later.
//
// Drop `account_deletion_requests_select_own` and the cross-user read case fails;
// drop `_delete_own` and the cross-user withdrawal case fails. That is the signal
// check.
//
// The two withdrawal cases go through `withdrawAccountDeletion`, so what is under
// test is the operation a user's Cancel button actually reaches, not a hand-written
// delete that resembles it.
//
// The fixture seeds cards only, never a deletion request, so each case below
// inserts its own through the user's own scoped client (which exercises
// `_insert_own`). teardown() deletes both auth users and the rows cascade on the
// `user_id references auth.users(id)` FK, so nothing needs explicit cleanup.

/** A date already in the past: Retention outlasts the date it announced. */
const ELAPSED = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

type FixtureClient = ReturnType<TwoUserFixture["a"]["scopedClient"]>;

/**
 * Assert a pending state announcing a given instant.
 *
 * Compared as instants, not strings: Postgres renders `timestamptz` with a
 * `+00:00` offset while `Date#toISOString` renders `Z`, so the raw string the
 * module (correctly) passes through unparsed is not byte-identical to the one
 * that was inserted.
 */
function expectPendingUntil(state: RetentionState, iso: string): void {
  expect(state.kind).toBe("pending");
  const until = state.kind === "pending" ? state.retentionUntil : null;
  expect(until).not.toBeNull();
  expect(new Date(until ?? "").getTime()).toBe(new Date(iso).getTime());
}

async function requestDeletion(client: FixtureClient, userId: string, retentionUntil: string): Promise<void> {
  const { error } = await client
    .from("account_deletion_requests")
    .insert({ user_id: userId, retention_until: retentionUntil });
  expect(error).toBeNull();
}

describe("resolveRetentionState — real Retention state and cross-user isolation (real RLS)", () => {
  let fx: TwoUserFixture;

  beforeAll(async () => {
    fx = await setupTwoUsers();
    // Only user A requests deletion, and with a window that has ALREADY elapsed.
    await requestDeletion(fx.a.scopedClient(), fx.a.id, ELAPSED);
  }, 30_000);

  afterAll(async () => {
    await fx.teardown();
  }, 30_000);

  it("keeps user A read-only after the date it announced has passed", async () => {
    // The invariant against a real row and a real clock: the row is what makes the
    // account pending, not the date on it. Only the nightly sweep reads the date.
    const state = await resolveRetentionState({ supabase: fx.a.scopedClient(), userId: fx.a.id });

    expectPendingUntil(state, ELAPSED);
    expect(new Date(ELAPSED).getTime()).toBeLessThan(Date.now());
  });

  it("does not show user B user A's pending deletion", async () => {
    // B asks about its own account and is writable: A's row is invisible under
    // `_select_own`, so a leak would lock an account that never asked to be
    // deleted.
    expect(await resolveRetentionState({ supabase: fx.b.scopedClient(), userId: fx.b.id })).toEqual({
      kind: "writable",
    });
  });

  it("does not let user B read user A's deletion request by asking for it directly", async () => {
    // The adversarial case: B's client, A's id. RLS denies a cross-user read by
    // returning no row (not an error), so the honest answer is "writable" — and
    // the thing that must never happen is A's retention date coming back here.
    const state = await resolveRetentionState({ supabase: fx.b.scopedClient(), userId: fx.a.id });

    expect(state).toEqual({ kind: "writable" });
  });

  it("does not let user B withdraw user A's deletion request", async () => {
    // The adversarial withdrawal: B drives the module's own withdraw operation
    // against A's id. Under `_delete_own` it matches no row, so PostgREST reports
    // success — the operation cannot distinguish "nothing of mine to withdraw"
    // from "not mine", and must not. The guarantee is what comes after: A is
    // still pending when read back THROUGH the module.
    expect(await withdrawAccountDeletion({ supabase: fx.b.scopedClient(), userId: fx.a.id })).toEqual({
      kind: "withdrawn",
    });

    expectPendingUntil(await resolveRetentionState({ supabase: fx.a.scopedClient(), userId: fx.a.id }), ELAPSED);
  });

  it("reports a writable account once its owner withdraws the request", async () => {
    // Runs last: A's own withdrawal succeeds under `_delete_own`, which proves the
    // writable result above comes from a real empty lookup and not from a
    // permanently blocked one.
    const aClient = fx.a.scopedClient();

    expect(await withdrawAccountDeletion({ supabase: aClient, userId: fx.a.id })).toEqual({ kind: "withdrawn" });
    expect(await resolveRetentionState({ supabase: aClient, userId: fx.a.id })).toEqual({ kind: "writable" });

    // And again, with nothing left to withdraw: harmless against a real database.
    expect(await withdrawAccountDeletion({ supabase: aClient, userId: fx.a.id })).toEqual({ kind: "withdrawn" });
    expect(await resolveRetentionState({ supabase: aClient, userId: fx.a.id })).toEqual({ kind: "writable" });
  });
});
