export interface LibraryFilter {
  q: string;
  /** `q` reduced to the allowlist that is inert inside a PostgREST `.or()` filter value. */
  safeQ: string;
  tag: string | null;
  noTag: boolean;
}

/**
 * Allowlist for a value interpolated into a PostgREST `.or()` filter: letters, digits,
 * whitespace and the punctuation that is inert in both the `or=(...)` grammar and a LIKE
 * pattern. Everything else collapses to a space.
 *
 * An allowlist rather than a denylist on purpose. `,` `(` `)` `"` escape the `or=(...)`
 * grammar; `%` `_` `\` `*` are LIKE metacharacters, which hand the caller control of the
 * search pattern and let a trailing `\` build a pattern Postgres rejects outright. Listing
 * what is permitted closes both classes, and anything added to the grammar later.
 *
 * `-` `.` `:` are safe in the value position: PostgREST splits `column.operator.value` on the
 * first two dots and takes the rest as the value, which is how it carries timestamps.
 */
const SAFE_Q_DISALLOWED = /[^\p{L}\p{N}\s'\-.:;!?]/gu;

/** Read `q`, `tag` and `no_tag` from the URL. `no_tag=1` wins over `tag`. */
export function parseLibraryFilter(params: URLSearchParams): LibraryFilter {
  const q = (params.get("q") ?? "").trim();
  const safeQ = q.replace(SAFE_Q_DISALLOWED, " ").trim();
  const noTag = params.get("no_tag") === "1";
  const rawTag = params.get("tag") ?? "";
  const tag = noTag || rawTag === "" ? null : rawTag;
  return { q, safeQ, tag, noTag };
}

/**
 * Minimal structural view of a PostgREST filter builder, so one helper serves the count and
 * page queries. Deliberately non-generic: PostgREST's builder types are too deep to unify
 * against a self-referential constraint (TS2589), so the helper returns the caller's own type.
 */
interface Filterable {
  eq(column: string, value: string): Filterable;
  is(column: string, value: null): Filterable;
  or(filters: string): Filterable;
}

/** Apply the saved-status, text-search and tag filters shared by the count and page queries. */
export function applyLibraryFilter<Q>(query: Q, filter: LibraryFilter): Q {
  let result = (query as unknown as Filterable).eq("status", "saved");
  /* eslint-disable-next-line no-restricted-syntax -- The only sanctioned dynamic `.or()` in the
     repo: PostgREST offers no OR without a raw filter string. `safeQ` is allowlisted at the
     single entry point above (`SAFE_Q_DISALLOWED`), so nothing that can escape the grammar or
     act as a LIKE metacharacter reaches here. Use `safeQ`, never `q`. */
  if (filter.safeQ) result = result.or(`front.ilike.%${filter.safeQ}%,back.ilike.%${filter.safeQ}%`);
  if (filter.noTag) result = result.is("tag", null);
  else if (filter.tag !== null) result = result.eq("tag", filter.tag);
  return result as unknown as Q;
}

/** Build a /library URL carrying the filter and page. */
export function buildLibraryHref(filter: Pick<LibraryFilter, "q" | "tag" | "noTag">, page = 1): string {
  const params = new URLSearchParams();
  if (filter.q) params.set("q", filter.q);
  if (filter.noTag) params.set("no_tag", "1");
  else if (filter.tag !== null) params.set("tag", filter.tag);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/library?${qs}` : "/library";
}
