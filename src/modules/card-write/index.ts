import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_TAG_LENGTH } from "@/lib/card-tag";
import { asNonEmptyString, canonicalizeTag, field, parseTag } from "./lib/fields";

// Entry point: read the Card fields of an untrusted request body.
//
// Every endpoint that writes a Card — POST /api/cards, PATCH /api/cards/[id] and
// the Draft insert in POST /api/generations — hands its body here and gets back
// either the fields ready to write or a refusal. The endpoint keeps its own query
// and maps the refusal to a status code; the rules for front, back and tag live
// only here.
//
// The tag rule: absent = leave it out of the write, null or blank = clear it,
// a string = set it, canonicalised to the spelling the user already has.

/** A refusal the endpoint returns as a 400, message and all. */
export type InvalidRefusal = { error: "invalid_card"; message: string } | { error: "invalid_tag"; message: string };

/** Why a body was refused. */
export type CardWriteRefusal =
  | InvalidRefusal
  /** The `card_tags` RPC failed; the endpoint answers 500 with its own message. */
  | { error: "db_error" };

/**
 * A validated tag, not yet canonicalised. Callers need not inspect it: pass it
 * to `resolveTag` once a Supabase client exists.
 */
export type TagRead =
  | { readonly kind: "absent" }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly tag: string };

/** The tag to write: `undefined` leaves the column out, `null` clears it. */
export type ResolvedTag = string | null | undefined;

export type Result<T, R extends CardWriteRefusal = CardWriteRefusal> =
  | { ok: true; value: T }
  | { ok: false; refusal: R };

export interface CardFields {
  front: string;
  back: string;
  tag: ResolvedTag;
}

const INVALID_CARD: InvalidRefusal = { error: "invalid_card", message: "Both front and back are required." };
const INVALID_TAG: InvalidRefusal = {
  error: "invalid_tag",
  message: `Tag must be at most ${MAX_TAG_LENGTH.toString()} characters.`,
};

/**
 * Validate the body's `tag` without touching the database, so a caller can
 * refuse a bad tag before doing anything expensive (the Draft path's OpenRouter
 * call).
 */
export function readTag(body: unknown): Result<TagRead, InvalidRefusal> {
  const raw = field(body, "tag");
  if (raw === undefined) return { ok: true, value: { kind: "absent" } };
  const parsed = parseTag(raw);
  if (!parsed.ok) return { ok: false, refusal: INVALID_TAG };
  if (parsed.tag === null) return { ok: true, value: { kind: "clear" } };
  return { ok: true, value: { kind: "set", tag: parsed.tag } };
}

/**
 * Turn a validated tag into the value to write. Only a set tag reads the
 * database; a failed `card_tags` RPC refuses with `db_error` so the write fails
 * closed rather than storing an uncanonicalised spelling.
 */
export async function resolveTag(read: TagRead, supabase: SupabaseClient): Promise<Result<ResolvedTag>> {
  if (read.kind === "absent") return { ok: true, value: undefined };
  if (read.kind === "clear") return { ok: true, value: null };
  try {
    return { ok: true, value: await canonicalizeTag(supabase, read.tag) };
  } catch {
    return { ok: false, refusal: { error: "db_error" } };
  }
}

/** Read trimmed `front` and `back` and the resolved tag; refuse in that order. */
export async function readCardFields(body: unknown, supabase: SupabaseClient): Promise<Result<CardFields>> {
  const front = asNonEmptyString(field(body, "front"));
  const back = asNonEmptyString(field(body, "back"));
  if (front === null || back === null) return { ok: false, refusal: INVALID_CARD };

  const tagRead = readTag(body);
  if (!tagRead.ok) return tagRead;
  const tag = await resolveTag(tagRead.value, supabase);
  if (!tag.ok) return tag;

  return { ok: true, value: { front, back, tag: tag.value } };
}
