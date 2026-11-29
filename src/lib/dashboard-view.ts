import type { SupabaseClient } from "@supabase/supabase-js";
import {
  librarySentence,
  resolveDashboardState,
  type DashboardState,
  type LibraryContext,
} from "@/lib/dashboard-state";

// Everything `/dashboard` needs, resolved behind one function.
//
// `dashboard-state.ts` already owns the *decision* as a pure function. What used to
// sit inline in `dashboard.astro`'s frontmatter — and so could not be reached by any
// test in this repo — was the data gathering around it: three count queries, the
// error merge, the transport-level catch, the unconfigured-Supabase branch and the
// library-sentence derivation. This module owns that, so the page's frontmatter is a
// client plus one `await`, and tests cross exactly the seam the page crosses.
//
// The client and the clock are parameters, never constructed here: the unit suite
// passes a recording fake, the integration suite passes a real user-scoped client,
// and `now` is required precisely so no test can accidentally fall back to the
// system clock and compare a count against a moving `next_due_at`.

/** What the page supplies. */
export interface DashboardViewDeps {
  /** `null` when `createClient(...)` returned null — an operator problem, not a user one. */
  supabase: SupabaseClient | null;
  /** `Astro.locals.isReadOnly` — the account is pending deletion. */
  isReadOnly: boolean;
  /** The instant the due-card predicate is evaluated against. Required; see above. */
  now: Date;
}

/** What the page renders. Nothing else is derived in the template. */
export interface DashboardView {
  state: DashboardState;
  /**
   * The library note's sentence, or `null` when the note must not render. The page
   * also reads this to decide whether its read-only state needs its own "Browse
   * library" link, so the two can never disagree about whether the note is there.
   */
  libraryText: string | null;
}

/** The three counts, or the fact that at least one of them could not be trusted. */
type CountsResult = { ok: true; dueCount: number; draftCount: number; libraryCount: number } | { ok: false };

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
async function fetchCounts(supabase: SupabaseClient, now: Date): Promise<CountsResult> {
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

/**
 * Resolve everything the dashboard renders.
 *
 * Never throws and never rejects: every failure mode — unconfigured Supabase, a
 * PostgREST error on any of the three counts, a transport failure — comes back as a
 * `DashboardState` the page can render.
 *
 * The queries run only when there is a client to run them on; the state kinds and
 * their priority are `resolveDashboardState`'s contract, not this module's.
 */
export async function loadDashboardView(deps: DashboardViewDeps): Promise<DashboardView> {
  const { supabase, isReadOnly, now } = deps;

  // `null` means no attempt was made, which is not the same fact as a failed attempt.
  // The `counts !== null` guard below is defensive only: when there is no client,
  // `configured: false` already wins, because an unconfigured Supabase outranks every
  // other signal in the resolver — pinned by dashboard-state.test.ts:74 ("an
  // unconfigured Supabase outranks every other signal, including a load error"). A
  // mutation check confirmed that dropping the guard changes no output anywhere, so do
  // not read it as load-bearing; it is here so the two facts stay distinguishable if
  // that precedence is ever revisited.
  const counts = supabase === null ? null : await fetchCounts(supabase, now);
  const loaded = counts?.ok ? counts : null;

  const state = resolveDashboardState({
    configured: supabase !== null,
    loadError: counts !== null && loaded === null,
    isReadOnly,
    dueCount: loaded?.dueCount ?? 0,
    draftCount: loaded?.draftCount ?? 0,
    libraryCount: loaded?.libraryCount ?? 0,
  });

  return { state, libraryText: libraryTextFor(state) };
}

/**
 * The library sentence, or `null`. The resolver has already decided whether a count
 * belongs on screen at all (it suppresses it wherever it would be a lie or noise),
 * so this only turns a surviving count into words.
 */
function libraryTextFor(state: DashboardState): string | null {
  const count: LibraryContext | undefined = "libraryCount" in state ? state.libraryCount : undefined;
  return count === undefined || count === null ? null : librarySentence(count);
}
