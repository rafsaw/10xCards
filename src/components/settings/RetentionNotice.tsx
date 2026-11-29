import { Notice } from "@/components/ui/Notice";
import CancelDeletionButton from "@/components/settings/CancelDeletionButton";
import { scheduledDeletionSentence } from "@/modules/retention/state";

interface RetentionNoticeProps {
  /** The raw `Astro.locals.retentionUntil`; the Retention module turns it into words. */
  retentionUntil: string | null;
}

// Composes Notice + CancelDeletionButton as one React island so settings.astro hydrates a
// single tree instead of passing a second island as a prop across the Astro/React boundary.
// Source: .ai/specs/briefs/2026-08-24-screen-migration-settings.md
//
// The sentence comes from the Retention module's pure entry point, which is the same
// place RetentionBanner.astro reads it from — the two used to hold separate copies that
// had drifted on the apostrophe. `state.ts` is pure, so importing it into a client island
// bundles no server code; the DB-facing entry points stay barred by `no-server-lib-in-client`.
export default function RetentionNotice({ retentionUntil }: RetentionNoticeProps) {
  const sentence = scheduledDeletionSentence(retentionUntil);

  return (
    <Notice
      variant="warning"
      action={
        <CancelDeletionButton className="border-warning text-warning hover:bg-warning-surface rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50" />
      }
    >
      {sentence.lead}
      <strong>{sentence.date}</strong>
      {sentence.tail}
    </Notice>
  );
}
