import { json, lockedDuringRetention } from "@/lib/api-route";
import { readCardFields } from "@/modules/card-write";

// No generated Supabase types in this codebase; narrow the .select() result
// locally and apply via .overrideTypes (consistent with save.ts).
interface CardId {
  id: string;
}

export const PATCH = lockedDuringRetention(async (_user, supabase, context) => {
  const id = context.params.id;
  if (!id) {
    return json({ error: "bad_request", message: "Card id is required." }, 400);
  }

  let payload: unknown;
  try {
    payload = await context.request.json();
  } catch {
    return json({ error: "bad_request", message: "Request body must be JSON." }, 400);
  }

  const read = await readCardFields(payload, supabase);
  if (!read.ok) {
    if (read.refusal.error === "db_error") {
      return json({ error: "db_error", message: "Could not update the card." }, 500);
    }
    return json(read.refusal, 400);
  }
  const { front, back, tag } = read.value;

  // Update only front/back (and tag when supplied). The cards_set_updated_at trigger bumps updated_at;
  // schedule fields (next_due_at, repetition, efactor, interval_days) are left
  // untouched so editing a typo does not reset review progress. RLS confines to
  // the owner; the status guard prevents editing drafts via this surface.
  const { data, error } = await supabase
    .from("cards")
    .update({ front, back, ...(tag !== undefined && { tag }) })
    .eq("id", id)
    .eq("status", "saved")
    .select("id")
    .overrideTypes<CardId[], { merge: false }>();

  if (error) {
    return json({ error: "db_error", message: "Could not update the card." }, 500);
  }
  if (data.length === 0) {
    return json({ error: "not_found", message: "Card not found." }, 404);
  }

  return json({ id: data[0].id }, 200);
});

export const DELETE = lockedDuringRetention(async (_user, supabase, context) => {
  const id = context.params.id;
  if (!id) {
    return json({ error: "bad_request", message: "Card id is required." }, 400);
  }

  // Hard delete. RLS confines to the owner; the status guard keeps this surface
  // limited to saved cards. The .select() lets us distinguish a real delete
  // (one row) from a no-op (zero rows -> 404).
  const { data, error } = await supabase
    .from("cards")
    .delete()
    .eq("id", id)
    .eq("status", "saved")
    .select("id")
    .overrideTypes<CardId[], { merge: false }>();

  if (error) {
    return json({ error: "db_error", message: "Could not delete the card." }, 500);
  }
  if (data.length === 0) {
    return json({ error: "not_found", message: "Card not found." }, 404);
  }

  return json({ ok: true }, 200);
});
