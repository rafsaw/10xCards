import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadDashboardViewWithClient } from "../client";

/**
 * `loadDashboardViewWithClient` is the dashboard's whole server side behind one call,
 * so these tests cross the module's `client.ts` entry point — the same seam
 * `dashboard.astro` crosses one `createClient` call later: a fake client in, a
 * `{ state, libraryText }` out. Nothing here renders a page, and nothing reaches past
 * an entry point into `lib/` or into the query builder.
 *
 * The fake records every chain call per query so the predicates themselves are
 * asserted — those predicates are the contract shared with review.astro,
 * generate.astro and library.astro, and a silently broadened one (a dropped
 * `.eq("status", "saved")`) would still produce a plausible-looking number.
 */

type ChainCall = [string, ...unknown[]];
interface RecordedQuery {
  table: string;
  calls: ChainCall[];
}

/** What a single count query resolves to: a count, a PostgREST error, or a throw. */
type QueryOutcome = { count: number | null } | { error: { message: string } } | { throws: true };

function fakeClient(outcomes: QueryOutcome[]) {
  const queries: RecordedQuery[] = [];
  let next = 0;

  const from = (table: string) => {
    const query: RecordedQuery = { table, calls: [] };
    queries.push(query);
    const outcome: QueryOutcome = outcomes[next++] ?? { count: 0 };

    const settle = (): Promise<{ count: number | null; error: unknown }> => {
      if ("throws" in outcome) return Promise.reject(new Error("transport failure"));
      if ("error" in outcome) return Promise.resolve({ count: null, error: outcome.error });
      return Promise.resolve({ count: outcome.count, error: null });
    };

    // A thenable rather than a promise: the chain must stay chainable until the
    // caller awaits it, which is how the real PostgREST builder behaves.
    const chain = {
      select: (...args: unknown[]) => (query.calls.push(["select", ...args]), chain),
      eq: (...args: unknown[]) => (query.calls.push(["eq", ...args]), chain),
      lte: (...args: unknown[]) => (query.calls.push(["lte", ...args]), chain),
      then: <T>(onFulfilled?: (value: { count: number | null; error: unknown }) => T, onRejected?: (e: unknown) => T) =>
        settle().then(onFulfilled, onRejected),
    };
    return chain;
  };

  return { client: { from } as unknown as SupabaseClient, queries };
}

const NOW = new Date("2026-03-04T10:00:00.000Z");

/** Counts in the order the module issues them: due, drafts, library. */
const counts = (due: number | null, draft: number | null, library: number | null): QueryOutcome[] => [
  { count: due },
  { count: draft },
  { count: library },
];

async function view(outcomes: QueryOutcome[], isReadOnly = false) {
  const { client, queries } = fakeClient(outcomes);
  const result = await loadDashboardViewWithClient({ supabase: client, isReadOnly, now: NOW });
  return { ...result, queries };
}

describe("loadDashboardViewWithClient — the three queries", () => {
  it("issues exactly three head-only exact counts against cards", async () => {
    const { queries } = await view(counts(0, 0, 0));

    expect(queries).toHaveLength(3);
    for (const query of queries) {
      expect(query.table).toBe("cards");
      expect(query.calls[0]).toEqual(["select", "id", { count: "exact", head: true }]);
    }
  });

  it("scopes the due count to saved cards whose next_due_at has passed, at the injected instant", async () => {
    const { queries } = await view(counts(0, 0, 0));

    expect(queries[0].calls.slice(1)).toEqual([
      ["eq", "status", "saved"],
      ["lte", "next_due_at", "2026-03-04T10:00:00.000Z"],
    ]);
  });

  it("scopes the draft count to status='draft' with no due-date predicate", async () => {
    const { queries } = await view(counts(0, 0, 0));

    expect(queries[1].calls.slice(1)).toEqual([["eq", "status", "draft"]]);
  });

  it("scopes the library count to every saved card, due or not", async () => {
    const { queries } = await view(counts(0, 0, 0));

    expect(queries[2].calls.slice(1)).toEqual([["eq", "status", "saved"]]);
  });

  it("filters by no user_id — RLS is what scopes the rows", async () => {
    const { queries } = await view(counts(1, 1, 1));

    for (const query of queries) {
      expect(query.calls.flat()).not.toContain("user_id");
    }
  });
});

describe("loadDashboardViewWithClient — no client configured", () => {
  it("reports not-configured and never renders a library sentence", async () => {
    const result = await loadDashboardViewWithClient({ supabase: null, isReadOnly: false, now: NOW });

    expect(result.state).toEqual({ kind: "not-configured" });
    expect(result.libraryText).toBeNull();
  });

  it("outranks a read-only account: an operator problem is not a user-facing one", async () => {
    const result = await loadDashboardViewWithClient({ supabase: null, isReadOnly: true, now: NOW });

    expect(result.state.kind).toBe("not-configured");
  });
});

describe("loadDashboardViewWithClient — failure modes", () => {
  it.each([
    ["the due count", 0],
    ["the draft count", 1],
    ["the library count", 2],
  ])("one PostgREST error on %s fails the whole screen", async (_label, index) => {
    const outcomes = counts(7, 3, 24);
    outcomes[index] = { error: { message: "postgrest exploded" } };

    const { state, libraryText } = await view(outcomes);

    expect(state).toEqual({ kind: "error" });
    // No count survived the failure, so no sentence may claim one.
    expect(libraryText).toBeNull();
  });

  it.each([
    ["the due count", 0],
    ["the draft count", 1],
    ["the library count", 2],
  ])("a transport-level throw on %s is caught, not propagated", async (_label, index) => {
    const outcomes = counts(7, 3, 24);
    outcomes[index] = { throws: true };

    const { state } = await view(outcomes);

    expect(state).toEqual({ kind: "error" });
  });

  it("never rejects, so the page every login lands on cannot become a 500", async () => {
    const { client } = fakeClient([{ throws: true }, { throws: true }, { throws: true }]);

    await expect(loadDashboardViewWithClient({ supabase: client, isReadOnly: false, now: NOW })).resolves.toEqual({
      state: { kind: "error" },
      libraryText: null,
    });
  });

  it("an error outranks read-only, and a read-only account outranks real counts", async () => {
    const failing = counts(7, 3, 24);
    failing[0] = { error: { message: "boom" } };

    expect((await view(failing, true)).state.kind).toBe("error");
    expect((await view(counts(7, 3, 24), true)).state).toEqual({ kind: "read-only", libraryCount: 24 });
  });

  it("treats a null count from a successful query as zero", async () => {
    // PostgREST can answer without a count header; the state must still be a real
    // state rather than NaN or undefined leaking into a sentence.
    const { state, libraryText } = await view(counts(null, null, null));

    expect(state).toEqual({ kind: "new-account" });
    expect(libraryText).toBeNull();
  });
});

describe("loadDashboardViewWithClient — the state it leads with", () => {
  it("leads with review when cards are due, and demotes drafts to a reminder", async () => {
    const { state } = await view(counts(7, 3, 24));

    expect(state).toEqual({ kind: "review-waiting", dueCount: 7, alsoWaitingDrafts: 3, libraryCount: 24 });
  });

  it("omits the drafts reminder when there are none", async () => {
    const { state } = await view(counts(7, 0, 24));

    expect(state).toEqual({ kind: "review-waiting", dueCount: 7, alsoWaitingDrafts: null, libraryCount: 24 });
  });

  it("leads with drafts only when nothing is due", async () => {
    const { state } = await view(counts(0, 3, 24));

    expect(state).toEqual({ kind: "drafts-waiting", draftCount: 3, libraryCount: 24 });
  });

  it("says caught up when the library is non-empty but nothing waits", async () => {
    const { state } = await view(counts(0, 0, 24));

    expect(state).toEqual({ kind: "caught-up", libraryCount: 24 });
  });

  it("says new account when all three counts are zero", async () => {
    const { state } = await view(counts(0, 0, 0));

    expect(state).toEqual({ kind: "new-account" });
  });

  it("is read-only when the account is pending deletion, whatever is due", async () => {
    const { state } = await view(counts(7, 3, 24), true);

    expect(state).toEqual({ kind: "read-only", libraryCount: 24 });
  });
});

describe("loadDashboardViewWithClient — libraryText", () => {
  it("writes the count into the sentence, pluralised", async () => {
    expect((await view(counts(0, 0, 24))).libraryText).toBe("Your library holds 24 saved cards.");
    expect((await view(counts(0, 0, 1))).libraryText).toBe("Your library holds 1 saved card.");
  });

  it("is null on a brand-new account, where a zero would be noise", async () => {
    expect((await view(counts(0, 0, 0))).libraryText).toBeNull();
  });

  it("survives a read-only account, because browsing still works", async () => {
    expect((await view(counts(7, 3, 2), true)).libraryText).toBe("Your library holds 2 saved cards.");
  });

  it("is null for a read-only account with an empty library — the page then offers its own link", async () => {
    const { state, libraryText } = await view(counts(0, 0, 0), true);

    expect(state).toEqual({ kind: "read-only", libraryCount: null });
    expect(libraryText).toBeNull();
  });

  it("accompanies every state that carries a surviving count", async () => {
    for (const outcomes of [counts(7, 0, 5), counts(0, 3, 5), counts(0, 0, 5)]) {
      const { libraryText } = await view(outcomes);
      expect(libraryText).toBe("Your library holds 5 saved cards.");
    }
  });
});
