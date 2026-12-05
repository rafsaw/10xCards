import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_TAG_LENGTH = 40;

/** What the tag input tells the user about its length cap. */
export interface TagLimit {
  /** True once the input refuses further typing. */
  atLimit: boolean;
  /** "12 / 40" — always shown under the input. */
  counter: string;
  /** Why typing stopped, once it has; otherwise null. */
  message: string | null;
}

/**
 * Describe `value` against `MAX_TAG_LENGTH`, counted in UTF-16 units as the
 * input's `maxLength` counts them (see TagField). That is stricter than
 * the API (`@/modules/card-write`), which counts code points after trimming: twenty emoji fill the
 * input although the API would take forty.
 */
export function describeTagLimit(value: string): TagLimit {
  const max = MAX_TAG_LENGTH;
  const atLimit = value.length >= max;
  return {
    atLimit,
    counter: `${value.length.toString()} / ${max.toString()}`,
    message: atLimit ? `Tags can be at most ${max.toString()} characters; the box takes no more.` : null,
  };
}

/** The caller's distinct tags, earliest-used first. Throws when the RPC fails. */
export async function listTags(supabase: SupabaseClient): Promise<string[]> {
  const res = await supabase.rpc("card_tags");
  if (res.error) throw new Error("card_tags rpc failed");
  const data: unknown = res.data;
  return Array.isArray(data) ? (data as string[]) : [];
}

/**
 * Distinct tags of the caller's SAVED cards, earliest first. Unlike `listTags`
 * (which includes drafts for autocomplete and for `@/modules/card-write`'s
 * canonicalization), this feeds the
 * library filter so it never offers a tag that matches no visible card.
 * RLS scopes the rows to the owner. Throws on query error.
 */
export async function listSavedTags(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("cards")
    .select("tag")
    .eq("status", "saved")
    .not("tag", "is", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error("saved tags query failed");
  const seen = new Set<string>();
  for (const row of data as { tag: string | null }[]) if (row.tag !== null) seen.add(row.tag);
  return [...seen];
}
