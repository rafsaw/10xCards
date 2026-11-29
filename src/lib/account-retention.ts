import { writeLockSentence } from "@/modules/retention/state";

// Single source of read-only enforcement for write routes. When the account is
// pending deletion (locals.isReadOnly, computed in middleware), every mutating
// handler returns this identical 403 right after its existing user null-check.
// Returns null when the account is writable so callers can proceed.
//
// The message comes from the Retention module, so an endpoint's refusal and a
// screen's gate cannot drift: "make changes" is this caller's action tail.
export function readOnlyGuard(locals: App.Locals): Response | null {
  if (!locals.isReadOnly) {
    return null;
  }
  return new Response(
    JSON.stringify({
      error: "account_read_only",
      message: writeLockSentence("make changes"),
    }),
    {
      status: 403,
      headers: { "Content-Type": "application/json" },
    },
  );
}
