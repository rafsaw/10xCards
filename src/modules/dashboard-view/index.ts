import type { AstroCookies } from "astro";
import { createClient } from "@/lib/supabase";
import { loadDashboardViewWithClient, type DashboardView } from "./client";

// Entry point: everything `/dashboard` needs, behind one call and one import.
//
// The page used to build the Supabase client itself and hand it in. That left the one
// screen every login lands on holding a database concern it never used for anything
// else — and an `.astro` frontmatter is the one place in this repo no test can
// execute, so the client's construction (and the `null` it returns when Supabase is
// unconfigured) sat outside every suite. It lives here now: the page passes the two
// things only it has — the request headers and the cookie jar — plus the clock and
// the read-only flag, and renders what comes back.
//
// `client.ts` is the same behaviour one step lower, with the client as a parameter;
// see the note there for why both are entry points.

export type { DashboardView } from "./client";

/** What the page supplies. Everything here is already in `Astro`. */
export interface DashboardRequest {
  /** `Astro.request.headers` — carries the auth cookie the session is read from. */
  headers: Headers;
  /** `Astro.cookies` — where a refreshed session is written back. */
  cookies: AstroCookies;
  /** `Astro.locals.isReadOnly` — the account is pending deletion. */
  isReadOnly: boolean;
  /** The instant the due-card predicate is evaluated against. Required, never defaulted. */
  now: Date;
}

/**
 * Resolve everything the dashboard renders, straight from the request.
 *
 * Never throws and never rejects. An unconfigured Supabase (`createClient` returning
 * `null`) is one of the states this answers with, not an error the page has to notice.
 */
export function loadDashboardView(request: DashboardRequest): Promise<DashboardView> {
  const { headers, cookies, isReadOnly, now } = request;

  return loadDashboardViewWithClient({
    supabase: createClient(headers, cookies),
    isReadOnly,
    now,
  });
}
