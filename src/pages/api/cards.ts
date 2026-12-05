import { json, lockedDuringRetention } from "@/lib/api-route";
import { readCardFields } from "@/modules/card-write";

// Shape returned by the insert .select(). No generated Supabase types in this
// codebase, so the loosely-typed result is narrowed here and applied via
// .overrideTypes (consistent with generate.astro / save.ts).
interface SavedCard {
  id: string;
  front: string;
  back: string;
  tag: string | null;
}

export const POST = lockedDuringRetention(async (user, supabase, context) => {
  let payload: unknown;
  try {
    payload = await context.request.json();
  } catch {
    return json({ error: "bad_request", message: "Request body must be JSON." }, 400);
  }

  const read = await readCardFields(payload, supabase);
  if (!read.ok) {
    if (read.refusal.error === "db_error") {
      return json({ error: "db_error", message: "Could not save the card." }, 500);
    }
    return json(read.refusal, 400);
  }
  // `tag` is left out of the insert entirely when the body has none.
  const { front, back, tag } = read.value;

  // A manually-created card enters the SR lifecycle immediately: status='saved'
  // AND next_due_at=now() so the review query surfaces it. interval_days,
  // repetition and efactor keep their column defaults (0, 0 and 2.5).
  const { data, error } = await supabase
    .from("cards")
    .insert({
      user_id: user.id,
      front,
      back,
      status: "saved",
      next_due_at: new Date().toISOString(),
      ...(tag !== undefined && { tag }),
    })
    .select("id, front, back, tag")
    .single()
    .overrideTypes<SavedCard, { merge: false }>();

  if (error) {
    return json({ error: "db_error", message: "Could not save the card." }, 500);
  }

  return json({ card: data }, 201);
});
