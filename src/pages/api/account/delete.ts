import type { APIRoute } from "astro";
import { createClient } from "@/lib/supabase";
import { requestAccountDeletion } from "@/modules/retention/client";

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Request account deletion (FR-016): place the account into the Retention state,
// whose length the Retention module owns. Does NOT call the read-only guard — a pending user re-requesting is a
// no-op that returns the existing window. The user stays logged in but the next
// navigation computes isReadOnly=true from the now-present request row.
export const POST: APIRoute = async (context) => {
  const user = context.locals.user;
  if (!user) {
    return json({ error: "unauthorized", message: "Login required." }, 401);
  }

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return json({ error: "supabase_unconfigured", message: "Database is not configured." }, 503);
  }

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
};
