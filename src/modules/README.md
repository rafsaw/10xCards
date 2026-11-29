# Modules

Everything under `src/modules/` is a **deep module**: a lot of behaviour behind a small interface. A module's **interface** is its **entry points** — the files at the module root. Everything in a subfolder is implementation and is invisible from outside.

```
src/modules/
  <name>/
    index.ts      ← an entry point (public). Import this from outside.
    client.ts     ← another entry point. A module may expose SEVERAL.
    lib/          ← implementation: private, free to import each other.
    tests/        ← co-located tests and fixtures (a subfolder, so private).
```

Modules are flat: one tier of immediate children under `src/modules/`. Internals may nest as deep as you like; a module may not contain another module. Copy `example/` as a starting point, or delete it once the convention is established.

## The four rules

`npm run lint:boundaries` (dependency-cruiser, `.dependency-cruiser.cjs`, also a CI step next to `lint`) enforces all four as errors.

**Entry-point boundary.** Code outside a module — a page, a component, `src/lib/`, another module — may import only that module's entry points, never anything under its subfolders. `import { loadDashboardView } from "@/modules/dashboard-view"` is fine; `@/modules/dashboard-view/lib/counts` is an error. If an outsider needs something from `lib/`, the answer is to export it from a root file, which makes widening the interface a visible decision.

**Intra-module freedom.** A module's own files import each other freely. The hiding is for outsiders; inside, arrange the implementation however the problem wants — including internal seams its own tests use.

**Tests through the entry points.** Files under `<module>/tests/` enter the module exactly where its callers do: they may import any module's entry points and their own `tests/` fixtures, never any module's internals — not even their own. That is the point rather than a restriction: if a fact is only reachable past the interface, either the interface is the wrong shape or the test is pinning something no caller depends on. Integration tests that cross several modules are fine. The `tests/` folder is also private in the other direction: nothing but a test may import a fixture.

**No cycles.** No dependency cycles, anywhere. Break one by extracting the shared piece or inverting a dependency.

## Entry points, not barrels

The public surface is _every_ root file, so prefer several small entry points (`index.ts`, `client.ts`, `state.ts`) over funnelling everything through one `index.ts`. Do **not** write a barrel that re-exports a whole subtree: it turns the module's interface back into its implementation, which is the thing the rules exist to prevent. Adding an entry point is just adding a root file.

`dashboard-view` is the worked example: `index.ts` is what the page calls (it builds its own Supabase client from the request), `client.ts` is the same behaviour with the client as a parameter — the seam the real-RLS integration suite needs — and `state.ts` is the pure resolver plus the sentences the template renders. The three count queries are in `lib/counts.ts` and nothing outside the module can see them.

## One known blind spot

dependency-cruiser follows the TypeScript graph only: imports written in `.astro` frontmatter are invisible to it (the same reason `no-orphans` warns about components only `.astro` files use). A deep import from a page is still a violation of the convention — it just will not be caught automatically, so keep logic out of frontmatter and behind a module entry point, where a test can reach it.
