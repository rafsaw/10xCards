import { exemptFromRetentionLock, json } from "@/lib/api-route";
import { withdrawAccountDeletion } from "@/modules/retention/client";

// Cancel a pending deletion (FR-018) and restore read-write. Built from
// `exemptFromRetentionLock`, the lifecycle exemption whose reason lives at that
// entry point in `@/lib/api-route`. Deleting the request row makes the next request
// recompute isReadOnly=false. Idempotent: deleting zero rows still returns ok.
export const POST = exemptFromRetentionLock(async (user, supabase) => {
  // Withdrawing a request that does not exist is a no-op the module answers
  // `withdrawn` to, which is what keeps this endpoint idempotent.
  const result = await withdrawAccountDeletion({ supabase, userId: user.id });

  if (result.kind === "failed") {
    return json({ error: "db_error", message: "Could not cancel your deletion request." }, 500);
  }

  return json({ ok: true }, 200);
});
