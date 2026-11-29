import { pluralise, titleise } from "./lib/impl";

// A copy-me template for a new module. Delete it once the repo has real ones.
//
// The shape to copy: one small entry point at the module root, the behaviour in
// `lib/`, the tests in `tests/`. Callers learn one function; the two rules about
// English plurals and title case stay inside, where they can grow without any caller
// learning about them.

/** A short, human-readable label for a count of something. */
export function describeCount(count: number, noun: string): string {
  return titleise(`${count.toString()} ${pluralise(noun, count)}`);
}
