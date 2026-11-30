import util from "node:util";

// Callback-style count kept for parity with the server-side helpers.
export const countAsync = util.promisify((cards: unknown[], done: (error: null, count: number) => void) =>
  done(null, cards.length),
);

export function countCards(cards: unknown[]): number {
  return cards.length;
}
