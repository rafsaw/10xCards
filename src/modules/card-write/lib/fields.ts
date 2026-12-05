import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_TAG_LENGTH, listTags } from "@/lib/card-tag";

/** A body field, or `undefined` when the body is not an object or lacks it. */
export function field(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null && name in body
    ? (body as Record<string, unknown>)[name]
    : undefined;
}

export function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type TagParse = { ok: true; tag: string | null } | { ok: false };

/**
 * Parse a present `tag` value: null or blank is "no tag", anything else must be
 * a string of at most MAX_TAG_LENGTH code points after trimming. Code points,
 * not UTF-16 units, to match Postgres `char_length`.
 */
export function parseTag(raw: unknown): TagParse {
  if (raw === null) return { ok: true, tag: null };
  if (typeof raw !== "string") return { ok: false };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, tag: null };
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points match Postgres char_length
  if ([...trimmed].length > MAX_TAG_LENGTH) return { ok: false };
  return { ok: true, tag: trimmed };
}

/**
 * The existing spelling (earliest-used first) of `tag` among the caller's tags,
 * compared case-insensitively; otherwise `tag` as typed. Throws when the
 * `card_tags` RPC fails.
 */
export async function canonicalizeTag(supabase: SupabaseClient, tag: string): Promise<string> {
  const existing = await listTags(supabase);
  const wanted = tag.toLowerCase();
  return existing.find((t) => t.toLowerCase() === wanted) ?? tag;
}
