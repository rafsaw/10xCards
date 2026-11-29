// Entry point: everything Retention says, and how long it lasts, as pure functions.
//
// Public because every screen that mentions Retention enters here: the global banner
// (`RetentionBanner.astro`), the settings screen and its notice, the delete control,
// and the three screen-level write gates on /generate, /library and /review. Before
// this module each of those held its own copy of the sentence — two of them had
// already drifted on how the apostrophe was escaped — and the number of days lived in
// three unconnected places. The sentences are the app's words, so they belong on the
// module's surface rather than in `.astro` files no test can execute.
//
// Nothing here touches the database, the clock or a server runtime, so the suite in
// `tests/` runs under the hermetic `environment: "node"` Vitest config.

/** How long Retention lasts. The one place in the app that knows. */
export const RETENTION_WINDOW_DAYS = 30;

/**
 * The scheduled-deletion sentence, in three parts because every caller emphasises
 * the date: `{lead}<strong>{date}</strong>{tail}`.
 *
 * Three parts rather than one string so the module keeps ownership of the words
 * *and* the formatting while the caller keeps ownership of the markup. A caller that
 * received the whole sentence pre-assembled could not bold the date; a caller that
 * received the date could — and before this module, did — wrap its own sentence
 * around it.
 */
export interface ScheduledDeletionSentence {
  lead: string;
  /** The date already rendered for a reader, e.g. "June 2, 2026". */
  date: string;
  tail: string;
}

/**
 * When the account goes, said to the user.
 *
 * `null`/missing → "soon": only reached transiently, because a live deletion request
 * always carries a date. Saying "soon" is the honest answer there — the account IS
 * scheduled — and it is why the date is formatted in here rather than by the caller,
 * which would have to invent the same fallback.
 */
export function scheduledDeletionSentence(retentionUntil: string | null): ScheduledDeletionSentence {
  return {
    lead: "Your account is scheduled for deletion on ",
    date: retentionUntil
      ? new Date(retentionUntil).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
      : "soon",
    tail: ". Until then it's read-only.",
  };
}

/**
 * Why a write was refused, and the one way out of it.
 *
 * One sentence with the blocked action as a parameter, so adding a screen means
 * naming an action rather than inventing a fourth phrasing of the same refusal. The
 * action is the verb phrase that completes "Cancel the deletion to …" — "generate
 * cards", "create cards", "review cards" — with no trailing period of its own.
 */
export function writeLockSentence(action: string): string {
  return `Your account is pending deletion and is read-only. Cancel the deletion to ${action}.`;
}

/**
 * Why a write was refused, as a body a caller can serialise verbatim.
 *
 * `error` is the identifier clients branch on; `message` is the same sentence the
 * screens show, so a 403 body and a screen's gate cannot drift.
 */
export interface WriteLockRefusal {
  error: "account_read_only";
  message: string;
}

/**
 * The write-lock decision: `null` when the account may be written to, a refusal when
 * Retention has made it read-only.
 *
 * Takes the flag rather than `App.Locals` so the rule stays a pure function of the
 * one fact it depends on, and no status code and no `Response` crosses the seam.
 * The caller pairs this with its own `json` helper and the 403 — HTTP stays outside
 * the module, which is what keeps this testable without a server runtime and keeps
 * the module from holding two conventions at once.
 *
 * Public for two callers, and no more: the prolog in `src/lib/api-route.ts`, which is
 * where every mutating endpoint now enters this decision from, and the module's own
 * hermetic suite, which asserts the refusal's identifier and message — neither of
 * which anything could reach while they were built inside a `Response`.
 */
export function writeLockRefusal(isReadOnly: boolean): WriteLockRefusal | null {
  if (!isReadOnly) {
    return null;
  }
  return { error: "account_read_only", message: writeLockSentence("make changes") };
}

/**
 * What deleting the account will mean, on the settings screen's danger zone.
 *
 * The window length is interpolated rather than written out: this sentence and the
 * confirmation below are the only two places that describe the window to a user in
 * prose, and before this module both spelled the number out independently of the
 * arithmetic that computes the date.
 */
export function retentionWindowExplanation(): string {
  return (
    `Deleting your account starts a ${RETENTION_WINDOW_DAYS}-day retention window. ` +
    "During that time your account stays read-only and you can cancel any time. " +
    "After it elapses, your account and all your cards are permanently deleted."
  );
}

/** The last question asked before a deletion request is sent. */
export function deleteAccountConfirmation(): string {
  return (
    `Delete your account? You'll have ${RETENTION_WINDOW_DAYS} days to cancel by logging in, ` +
    "after which all your cards are permanently deleted."
  );
}
