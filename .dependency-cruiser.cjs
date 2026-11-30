// Deep-module enforcement plus this repo's own layering rules.
//
// Each module under MODULES_ROOT is a DEEP MODULE: a lot of behaviour behind a small
// interface. A module's PUBLIC SURFACE is its ENTRY POINTS — the files at the module
// root. Implementation lives in SUBFOLDERS and is private (by convention `lib/` for
// implementation and `tests/` for tests, though ANY subfolder is private, so a new
// folder never needs a change here). A module may expose several small entry points
// (index.ts, client.ts, state.ts, …); prefer that over one giant barrel index.
//
// See src/modules/README.md. The only thing you should ever need to edit below is
// MODULES_ROOT.

/** Where modules live. One immediate child dir per module (flat, no nesting). */
const MODULES_ROOT = "src/modules";

/**
 * Every Node builtin, as dependency-cruiser names it in the graph: it strips the
 * `node:` prefix, so `import "node:util"` arrives as `util`. Generated rather
 * than hand-listed so a builtin added by a future Node release is covered too.
 */
const NODE_BUILTIN = `^(?:node:)?(?:${require("node:module")
  .builtinModules.filter((name) => !name.startsWith("_"))
  .map((name) => name.replace(/^node:/, ""))
  .join("|")})$`;

const R = MODULES_ROOT;
/**
 * A module's private internals: anything nested inside a module subfolder. The
 * module's root files are its entry points and are NOT matched here: they stay
 * importable from outside.
 */
const MODULE_INTERNALS = `^${R}/[^/]+/[^/]+/`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "entrypoint-boundary-from-app",
      severity: "error",
      comment:
        "App code may import a module's entry points (its root files), but nothing inside its subfolders. Export what you need from a root file instead.",
      from: { pathNot: `^${R}/` }, // importer is NOT inside any module
      to: { path: MODULE_INTERNALS },
    },
    {
      name: "entrypoint-boundary-across-modules",
      severity: "error",
      comment:
        "A module's own files import each other freely, but may reach OTHER modules only through their entry points, never their internals.",
      // importer is inside a module ($1), but is not a test file
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
      to: {
        path: MODULE_INTERNALS,
        pathNot: `^${R}/$1/`, // same module -> intra-module freedom
      },
    },
    {
      name: "tests-through-entrypoints",
      severity: "error",
      comment:
        "A module's tests exercise it through its entry points like everyone else: they may import any module's entry points and their own tests/ fixtures, but never any module's internals, not even their own.",
      from: { path: `^${R}/([^/]+)/tests/` }, // a test file, in module $1
      to: {
        path: MODULE_INTERNALS,
        pathNot: `^${R}/$1/tests/`, // own tests/ fixtures -> allowed
      },
    },
    {
      name: "tests-folder-is-private",
      severity: "error",
      comment: "A module's tests/ folder is reachable only from tests: nothing else may import fixtures.",
      from: { pathNot: `^${R}/[^/]+/tests/` }, // importer is not itself a test
      to: { path: `^${R}/[^/]+/tests/` },
    },

    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular dependencies make modules hard to reason about and to test in isolation. Break the cycle by extracting the shared piece or inverting one of the dependencies.",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "Unreachable module — nothing imports it and it imports nothing. Either wire it up or delete it.",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)\\.[^/]+\\.(js|cjs|mjs|ts|json)$", // dotfiles like .eslintrc
          "\\.d\\.ts$", // type declarations (env.d.ts)
          "(^|/)tsconfig\\.json$",
          "(^|/)(astro|vitest|playwright|wrangler)\\.config\\.[^/]+$",
        ],
      },
      to: {},
    },
    {
      name: "api-not-imported-by-client",
      severity: "error",
      comment:
        "API route handlers (src/pages/api/**) are server endpoints. They must not be imported by other modules — call them over HTTP. Share logic by extracting it into src/lib instead.",
      from: { pathNot: "^src/pages/api/" },
      to: { path: "^src/pages/api/" },
    },
    {
      name: "api-no-react-components",
      severity: "error",
      comment: "API routes run on the server and must not pull in React UI components. Keep server logic in src/lib.",
      from: { path: "^src/pages/api/" },
      to: { path: "^src/components/.+\\.(tsx|jsx)$" },
    },
    {
      name: "no-server-lib-in-client",
      severity: "error",
      comment:
        "Server-only helpers (Supabase admin, OpenRouter, retention, the route entry points, observability) carry secrets/Node APIs and must never be bundled into client React components. Access them through API routes. The retention module is named here as a whole with its PURE entry point (state.ts) exempted: a client island may render the Retention sentences, but nothing that touches the database or builds a Response may cross into a bundle.",
      from: { path: "^src/components/.+\\.(tsx|jsx)$" },
      to: {
        path: "^src/lib/(supabase|openrouter|observability|api-route)\\.ts$|^src/modules/retention/",
        pathNot: "^src/modules/retention/state\\.ts$",
      },
    },
    {
      name: "no-node-builtin-in-client",
      severity: "error",
      comment:
        "A client island ships its WHOLE import graph to the browser. Vite externalizes a Node builtin reached from there instead of failing the build, so typecheck, build and SSR all stay green and the island throws at HYDRATE — every control inside it goes dead while the server-rendered markup around it still looks correct. That is how `node:util`, imported by card-count.ts for a promisified card count, killed Edit and Delete on /library while the search (an Astro form, no JS) kept working and masked it. `reachable` rather than a direct-dependency check because the builtin is usually several hops from the island, as it was there. Keep Node-only work behind an API route or in src/lib, reached over HTTP.",
      from: { path: "^src/components/.+\\.(tsx|jsx)$" },
      to: { path: NODE_BUILTIN, reachable: true },
    },
    {
      name: "not-to-test",
      severity: "error",
      comment: "Production code must not depend on test files.",
      from: { pathNot: "\\.(test|spec|integration\\.test)\\.[^.]+$" },
      to: { path: "\\.(test|spec|integration\\.test)\\.[^.]+$" },
    },
    {
      name: "no-dev-dep-in-src",
      severity: "error",
      comment:
        "A devDependency leaked into shipped source. Move it to dependencies or keep its use in tests/config only.",
      from: { path: "^src/", pathNot: "\\.(test|spec|integration\\.test)\\.[^.]+$" },
      to: {
        dependencyTypes: ["npm-dev"],
        dependencyTypesNot: ["type-only"],
        pathNot: ["node_modules/@types/"],
      },
    },
    {
      name: "no-deprecated-core",
      severity: "warn",
      comment: "Deprecated Node core module — find a maintained replacement.",
      from: {},
      to: { dependencyTypes: ["core"], path: ["^(punycode|domain|sys|querystring)$"] },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      comment: "Depends on an npm package that isn't declared in package.json.",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },

    // --- Layering (optional, off by default) ---------------------------------
    // Interface-hiding above controls HOW you import (through the entry points).
    // Layering controls WHICH modules may depend on which. Add rules here, e.g.:
    //
    // {
    //   name: "ui-may-not-depend-on-billing",
    //   severity: "error",
    //   from: { path: `^${R}/ui/` },
    //   to: { path: `^${R}/billing/` },
    // },
  ],

  options: {
    doNotFollow: { path: ["node_modules"] },

    exclude: {
      path: ["\\.astro/", "^dist/", "^public/", "^supabase/", "^context/", "^\\.claude/"],
    },

    tsConfig: { fileName: "tsconfig.json" },

    tsPreCompilationDeps: true,

    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
    },

    reporterOptions: {
      dot: { collapsePattern: "node_modules/(@[^/]+/[^/]+|[^/]+)" },
      archi: {
        collapsePattern: "^(src/modules/[^/]+|src/(pages/api|pages|components|lib|layouts))",
      },
    },
  },
};
