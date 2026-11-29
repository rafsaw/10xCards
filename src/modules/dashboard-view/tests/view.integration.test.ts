import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTwoUsers, type TwoUserFixture } from "../../../../test/integration/two-user-fixture";
import { loadDashboardViewWithClient } from "../client";

// `loadDashboardViewWithClient` against real Postgres and real RLS.
//
// The unit suite (view.test.ts) pins the chain calls the module makes. It
// cannot tell whether those calls mean what they are supposed to mean: that
// `count: "exact", head: true` really yields a number, that `lte("next_due_at", now)`
// really excludes a card due tomorrow, and — the load-bearing one — that no count
// ever includes another user's cards. Only a real database answers those, so this
// suite runs the two-user fixture and hands each user's REAL scoped client straight
// to the module. No `createClient` mock is needed: the client is a parameter of this
// entry point, which is the whole point of the seam — `index.ts`, the entry point the
// page uses, is the one that builds a client of its own.
//
// Drop `cards_select_own` and the cross-user cases below fail — that is the signal
// check. Every count is deliberately distinct between the two users, so a leak shows
// up as a wrong number rather than a coincidentally equal one.
//
// Test order matters in one direction only: the last case deletes every card user B
// owns, so it runs after the cases that read B's deck. Nothing reads B afterwards.

// Seed timestamps hang off module load; the instant the module is *queried* at is
// captured at the end of `beforeAll` instead. That ordering is load-bearing: the
// fixture stamps its own seeded card `next_due_at: new Date()` while setup runs, so a
// `now` captured before setup leaves that card not-yet-due and the due count short by
// one. An hour back and a day forward are both wide enough to survive setup latency.
const SEED_BASE = new Date();
const PAST = new Date(SEED_BASE.getTime() - 60 * 60 * 1000).toISOString();
const FUTURE = new Date(SEED_BASE.getTime() + 24 * 60 * 60 * 1000).toISOString();

type FixtureClient = ReturnType<TwoUserFixture["a"]["scopedClient"]>;

interface SeedCard {
  status: "draft" | "saved";
  next_due_at?: string | null;
}

async function seed(client: FixtureClient, userId: string, cards: SeedCard[]): Promise<void> {
  const rows = cards.map((card, index) => ({
    user_id: userId,
    front: `front-${userId}-${index}`,
    back: `back-${userId}-${index}`,
    status: card.status,
    next_due_at: card.next_due_at ?? null,
  }));
  const { error } = await client.from("cards").insert(rows);
  expect(error).toBeNull();
}

describe("loadDashboardViewWithClient — real counts and cross-user isolation (real RLS)", () => {
  let fx: TwoUserFixture;
  /** The instant every case below queries at — after all seeding has landed. */
  let now: Date;

  beforeAll(async () => {
    fx = await setupTwoUsers();

    // User A: 2 due (the fixture's seeded card, due at setup time, plus one an hour
    // overdue), 1 saved but not due until tomorrow, 3 drafts.
    //   due = 2, draft = 3, library = 3
    await seed(fx.a.scopedClient(), fx.a.id, [
      { status: "saved", next_due_at: PAST },
      { status: "saved", next_due_at: FUTURE },
      { status: "draft" },
      { status: "draft" },
      { status: "draft" },
    ]);

    // User B: nothing due, nothing drafted, 4 saved — so B is "caught up" while A is
    // "review-waiting". The fixture seeds B a card due now, so push it out first.
    const bClient = fx.b.scopedClient();
    const { error: pushOut } = await bClient.from("cards").update({ next_due_at: FUTURE }).eq("id", fx.b.seededCardId);
    expect(pushOut).toBeNull();
    await seed(bClient, fx.b.id, [
      { status: "saved", next_due_at: FUTURE },
      { status: "saved", next_due_at: FUTURE },
      { status: "saved", next_due_at: null },
    ]);

    now = new Date();
  }, 30_000);

  afterAll(async () => {
    await fx.teardown();
  }, 30_000);

  it("counts only user A's cards, and only the saved ones already due", async () => {
    const { state, libraryText } = await loadDashboardViewWithClient({
      supabase: fx.a.scopedClient(),
      isReadOnly: false,
      now,
    });

    // B owns 4 saved cards and A owns 3; a leak across the policy would show here as
    // libraryCount 7. The card due tomorrow is saved but not due: dueCount stays 2.
    expect(state).toEqual({ kind: "review-waiting", dueCount: 2, alsoWaitingDrafts: 3, libraryCount: 3 });
    expect(libraryText).toBe("Your library holds 3 saved cards.");
  });

  it("counts only user B's cards, so B is caught up while A has work waiting", async () => {
    const { state, libraryText } = await loadDashboardViewWithClient({
      supabase: fx.b.scopedClient(),
      isReadOnly: false,
      now,
    });

    // A's 2 due cards and 3 drafts are invisible here: either would move B off
    // "caught-up" entirely, not just change a number.
    expect(state).toEqual({ kind: "caught-up", libraryCount: 4 });
    expect(libraryText).toBe("Your library holds 4 saved cards.");
  });

  it("moves the whole screen with the clock, not with the data", async () => {
    // Same rows, same user, an instant two days later: the card due tomorrow is now
    // overdue, so the due count rises by one without a single write.
    const later = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const { state } = await loadDashboardViewWithClient({
      supabase: fx.a.scopedClient(),
      isReadOnly: false,
      now: later,
    });

    expect(state).toEqual({ kind: "review-waiting", dueCount: 3, alsoWaitingDrafts: 3, libraryCount: 3 });
  });

  it("suppresses a read-only account's blocked counts but keeps its real library count", async () => {
    const { state, libraryText } = await loadDashboardViewWithClient({
      supabase: fx.a.scopedClient(),
      isReadOnly: true,
      now,
    });

    expect(state).toEqual({ kind: "read-only", libraryCount: 3 });
    expect(libraryText).toBe("Your library holds 3 saved cards.");
  });

  it("reaches new-account against a genuinely empty deck", async () => {
    // Runs last: this empties user B. Proves the zero-count state is reachable from
    // real query results, not only from a fake that returns zeros.
    const bClient = fx.b.scopedClient();
    const { error } = await bClient.from("cards").delete().eq("user_id", fx.b.id);
    expect(error).toBeNull();

    const { state, libraryText } = await loadDashboardViewWithClient({ supabase: bClient, isReadOnly: false, now });

    expect(state).toEqual({ kind: "new-account" });
    expect(libraryText).toBeNull();
  });
});
