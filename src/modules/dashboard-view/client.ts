import type { SupabaseClient } from "@supabase/supabase-js";
import { librarySentence, resolveDashboardState, type DashboardState, type LibraryContext } from "./state";
import { fetchCounts } from "./lib/counts";

// Entry point: the dashboard's whole server side, against a Supabase client the
// caller already has.
//
// Two entry points, deliberately. `index.ts` is what `/dashboard` calls: it takes the
// request and builds its own client, so the page knows nothing about the database.
// This one is the same behaviour with the client as a *parameter* — the seam the unit
// suite crosses with a recording fake and the integration suite crosses with a real
// user-scoped client out of the two-user fixture. That second caller is why the seam
// is public rather than an internal of `lib/`: RLS isolation can only be proven with
// a real scoped client, and the test must enter the module exactly where the page
// does, one `createClient` call later.
//
// `state.ts` already owns the *decision* as a pure function and `lib/counts.ts` owns
// the three queries. What this file owns is the join between them: which failure is
// which, and what the page is allowed to say about a count that did not survive.
//
// The clock is a parameter, never read here: `now` is required precisely so no test
// can accidentally fall back to the system clock and compare a count against a
// moving `next_due_at`.

/** What a caller holding a Supabase client supplies. */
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

/**
 * Resolve everything the dashboard renders, from a client the caller owns.
 *
 * Never throws and never rejects: every failure mode — unconfigured Supabase, a
 * PostgREST error on any of the three counts, a transport failure — comes back as a
 * `DashboardState` the page can render.
 *
 * The queries run only when there is a client to run them on; the state kinds and
 * their priority are `resolveDashboardState`'s contract, not this module's.
 */
export async function loadDashboardViewWithClient(deps: DashboardViewDeps): Promise<DashboardView> {
  const { supabase, isReadOnly, now } = deps;

  // `null` means no attempt was made, which is not the same fact as a failed attempt.
  // The `counts !== null` guard below is defensive only: when there is no client,
  // `configured: false` already wins, because an unconfigured Supabase outranks every
  // other signal in the resolver — pinned by tests/state.test.ts:74 ("an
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
