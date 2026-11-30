import { MAX_TAG_LENGTH } from "@/lib/card-tag";

/** What the tag input tells the user about its length cap. */
export interface TagLimit {
  /** The cap the input enforces; the same number the API validates against. */
  max: number;
  /** Characters typed so far, as the browser's `maxLength` counts them. */
  count: number;
  /** True once the input refuses further typing. */
  atLimit: boolean;
  /** "12/40" — always shown under the input. */
  counter: string;
  /** Why typing stopped, once it has; otherwise null. */
  message: string | null;
}

/**
 * Describe `value` against the tag length cap. Counts UTF-16 code units, because
 * that is what the input's `maxLength` enforces: the message has to appear at the
 * moment the browser stops accepting keystrokes, or it explains nothing.
 */
export function describeTagLimit(value: string): TagLimit {
  const max = MAX_TAG_LENGTH;
  const count = value.length;
  const atLimit = count >= max;
  return {
    max,
    count,
    atLimit,
    counter: `${count.toString()}/${max.toString()}`,
    message: atLimit ? `Tags can be at most ${max.toString()} characters.` : null,
  };
}
