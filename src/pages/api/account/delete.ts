import { exemptFromRetentionLock, json } from "@/lib/api-route";
import { requestAccountDeletion } from "@/modules/retention/client";

// Request account deletion (FR-016): place the account into the Retention state,
// whose length the Retention module owns. Built from `exemptFromRetentionLock`, the
// lifecycle exemption whose reason lives at that entry point in `@/lib/api-route`;
// here it means a user already under Retention can re-request, which is the no-op
// below. The user stays logged in, but the next navigation computes isReadOnly=true
// from the now-present request row.
export const POST = exemptFromRetentionLock(async (user, supabase) => {
  // The Retention module owns the window, what a repeat request means, and the
  // table it is recorded in. All that is left here is the status code.
  const result = await requestAccountDeletion({ supabase, userId: user.id, now: new Date() });

  switch (result.kind) {
    case "created":
      return json({ ok: true, retention_until: result.retentionUntil }, 201);
    case "already-pending":
      // 200, not 201: nothing was created, and the window is the one the user
      // already had. Re-requesting must never cost them days.
      return json({ ok: true, retention_until: result.retentionUntil }, 200);
    case "window-unreadable":
      return json({ error: "db_error", message: "Could not read your deletion request." }, 500);
    case "not-started":
      return json({ error: "db_error", message: "Could not request account deletion." }, 500);
  }
});
