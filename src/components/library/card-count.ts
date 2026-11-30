// Shipped to the browser as part of the CardList island — must stay free of Node
// builtins. An earlier revision wrapped this count in `util.promisify` from
// `node:util`; Vite externalized the import, CardList threw on hydrate and every
// Edit/Delete on /library went dead. The `no-node-builtin-in-client` rule in
// .dependency-cruiser.cjs guards the whole island graph against a repeat.
export function countCards(cards: unknown[]): number {
  return cards.length;
}
