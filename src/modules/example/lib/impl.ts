// Implementation, hidden in a subfolder: nothing outside `src/modules/example/` may
// import this file, not even the module's own tests. Change it freely — the only
// contract is the one `../index.ts` publishes.

/** Naive English pluralisation. Enough for a template; not enough for real copy. */
export function pluralise(noun: string, count: number): string {
  if (count === 1) return noun;
  return /(s|x|z|ch|sh)$/.test(noun) ? `${noun}es` : `${noun}s`;
}

/** Upper-cases the first letter and leaves the rest alone. */
export function titleise(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}
