import type { SupabaseClient } from "@supabase/supabase-js";

// The three count queries, hidden inside the module.
//
// Nothing outside `src/modules/dashboard-view/` may import this file: it is the
// implementation behind the module's entry points, and the predicates below are the
// part most likely to change shape (a fourth count, a different due definition) while
// the module's interface stays `{ state, libraryText }`.

/** The three counts, or the fact that at least one of them could not be trusted. */
export type CountsResult = { ok: true; dueCount: number; draftCount: number; libraryCount: number } | { ok: false };

/**
 * The three counts, with the same predicates as the pages that own each number:
 * `review.astro` for due cards, `generate.astro` for drafts, `library.astro` for the
 * saved deck.
 *
 * No `user_id` filter on any query: row-level security scopes every read to the
 * signed-in user in the database. Verified against
 * supabase/migrations/20260527150510_cards_and_account_deletion.sql:36-40 —
 * `enable row level security` plus `cards_select_own … using ((select auth.uid()) = user_id)`,
 * the only SELECT policy on the table — reached through the app's single anon-key
 * client (src/lib/supabase.ts), whose `authenticated` role does not own the table and
 * so cannot bypass the policy. `head: true` sends no rows over the wire, only the count.
 *
 * Both failure shapes collapse to `{ ok: false }`, and that is the point of the
 * `try`: PostgREST problems come back as `{ error }`, but a transport-level failure
 * (DNS, TLS, a dropped connection to Supabase) *throws*. Uncaught, that would turn
 * the page every login lands on into a 500 — strictly worse than the error state this
 * screen was designed to show, which keeps review, generate and library reachable.
 */
export async function fetchCounts(supabase: SupabaseClient, now: Date): Promise<CountsResult> {
  const nowIso = now.toISOString();

  try {
    const [due, drafts, library] = await Promise.all([
      supabase
        .from("cards")
        .select("id", { count: "exact", head: true })
        .eq("status", "saved")
        .lte("next_due_at", nowIso),
      supabase.from("cards").select("id", { count: "exact", head: true }).eq("status", "draft"),
      supabase.from("cards").select("id", { count: "exact", head: true }).eq("status", "saved"),
    ]);

    // One failed count fails all three. Never render a zero that came from a failed
    // query: "0 cards are due for review" after a failed count is a lie that stops
    // someone from studying — so no partial result is ever handed to the resolver.
    if (due.error || drafts.error || library.error) return { ok: false };

    return {
      ok: true,
      dueCount: due.count ?? 0,
      draftCount: drafts.count ?? 0,
      libraryCount: library.count ?? 0,
    };
  } catch {
    return { ok: false };
  }
}
