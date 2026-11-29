import { describe, expect, it } from "vitest";
import {
  RETENTION_WINDOW_DAYS,
  deleteAccountConfirmation,
  retentionWindowExplanation,
  scheduledDeletionSentence,
  writeLockRefusal,
  writeLockSentence,
} from "../state";

/**
 * The Retention module's words, asserted as produced output.
 *
 * Oracle discipline: every string below is the sentence the screens render today,
 * copied from the shipped templates (`RetentionBanner.astro`, `settings.astro`,
 * `RetentionNotice.tsx`, `DeleteAccountButton.tsx`, the three screen gates) and not
 * read back off `state.ts`. That direction matters here more than usual: the two
 * copies of the scheduled-deletion sentence had drifted (`it's` vs `it&apos;s`), and
 * the predecessor of these tests regexed a component's source, which is exactly why
 * it could not see the drift.
 */

describe("scheduledDeletionSentence", () => {
  it("says when the account goes, with the date in its own part so a caller can emphasise it", () => {
    const sentence = scheduledDeletionSentence("2026-06-02T12:00:00.000Z");

    expect(sentence.lead).toBe("Your account is scheduled for deletion on ");
    expect(sentence.date).toBe("June 2, 2026");
    expect(sentence.tail).toBe(". Until then it's read-only.");
  });

  it('falls back to "soon" when no date is available, rather than leaving a gap in the sentence', () => {
    expect(scheduledDeletionSentence(null).date).toBe("soon");
  });
});

describe("writeLockSentence", () => {
  it("refuses a write with the reason and the way out, taking only the blocked action as a parameter", () => {
    expect(writeLockSentence("generate cards")).toBe(
      "Your account is pending deletion and is read-only. Cancel the deletion to generate cards.",
    );
    expect(writeLockSentence("create cards")).toBe(
      "Your account is pending deletion and is read-only. Cancel the deletion to create cards.",
    );
    expect(writeLockSentence("review cards")).toBe(
      "Your account is pending deletion and is read-only. Cancel the deletion to review cards.",
    );
    // The endpoint refusal is the fourth member of the same family, so a screen's
    // gate and a 403 body cannot say different things about the same account.
    expect(writeLockSentence("make changes")).toBe(
      "Your account is pending deletion and is read-only. Cancel the deletion to make changes.",
    );
  });
});

describe("writeLockRefusal", () => {
  it("refuses a write while the account is read-only, naming the error and carrying the sentence", () => {
    expect(writeLockRefusal(true)).toEqual({
      error: "account_read_only",
      message: "Your account is pending deletion and is read-only. Cancel the deletion to make changes.",
    });
  });

  it("allows the write when the account is not read-only", () => {
    expect(writeLockRefusal(false)).toBeNull();
  });

  it("carries no status code and no response, so the hermetic suite needs no server runtime", () => {
    const refusal = writeLockRefusal(true);

    expect(refusal).not.toBeInstanceOf(Response);
    expect(refusal === null ? [] : Object.keys(refusal)).toEqual(["error", "message"]);
  });
});

describe("the length of the Retention window", () => {
  it("is 30 days", () => {
    expect(RETENTION_WINDOW_DAYS).toBe(30);
  });

  it("is the number the settings screen explains the danger zone with", () => {
    expect(retentionWindowExplanation()).toBe(
      "Deleting your account starts a 30-day retention window. During that time your account stays read-only and you can cancel any time. After it elapses, your account and all your cards are permanently deleted.",
    );
  });

  it("is the number the delete control asks for confirmation with", () => {
    expect(deleteAccountConfirmation()).toBe(
      "Delete your account? You'll have 30 days to cancel by logging in, after which all your cards are permanently deleted.",
    );
  });
});
