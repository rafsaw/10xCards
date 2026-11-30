/* eslint-disable @typescript-eslint/no-deprecated -- tseslint.config() is the only way to use extends; core defineConfig has incompatible API */
import { includeIgnoreFile } from "@eslint/config-helpers";
import eslint from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import eslintPluginAstro from "eslint-plugin-astro";
import pluginReact from "eslint-plugin-react";
import reactCompiler from "eslint-plugin-react-compiler";
import eslintPluginReactHooks from "eslint-plugin-react-hooks";
import path from "node:path";
import tseslint from "typescript-eslint";

const gitignorePath = path.resolve(import.meta.dirname, ".gitignore");

const baseConfig = tseslint.config({
  extends: [eslint.configs.recommended, tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
  languageOptions: {
    parserOptions: {
      projectService: true,
      tsconfigRootDir: import.meta.dirname,
    },
  },
  rules: {
    "no-console": "warn",
    "no-unused-vars": "off",
    "@typescript-eslint/no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
    // PostgREST's `.or()` takes a raw filter string that postgrest-js appends verbatim to the
    // query string (PostgrestFilterBuilder: `searchParams.append('or', `(${filters})`)`) — it
    // parameterises nothing. `,` `(` `)` `"` in an interpolated value break out of the
    // `or=(...)` grammar, and `%` `_` `\` `*` are LIKE metacharacters. `.or()` itself stays
    // allowed; only a non-literal argument is restricted, so the one sanctioned call site is an
    // auditable inline exception instead of an invisible convention.
    "no-restricted-syntax": [
      "error",
      {
        selector:
          "CallExpression[callee.property.name='or'] > :not(Literal, ObjectExpression, TemplateLiteral[expressions.length=0]).arguments",
        message:
          "PostgREST .or() does not parameterise its filter string. Pass a literal; filter user input with .eq()/.ilike(), which encode the value.",
      },
    ],
  },
});

const reactConfig = tseslint.config({
  files: ["**/*.{js,jsx,ts,tsx}"],
  extends: [pluginReact.configs.flat.recommended],
  languageOptions: {
    ...pluginReact.configs.flat.recommended.languageOptions,
    globals: {
      window: true,
      document: true,
    },
  },
  plugins: {
    "react-hooks": eslintPluginReactHooks,
    "react-compiler": reactCompiler,
  },
  settings: { react: { version: "detect" } },
  rules: {
    ...eslintPluginReactHooks.configs.recommended.rules,
    "react/react-in-jsx-scope": "off",
    "react-compiler/react-compiler": "error",
  },
});

const astroConfig = tseslint.config({
  files: ["**/*.astro"],
  rules: {
    "astro/no-set-html-directive": "error",
    "astro/no-unused-css-selector": "warn",
    "astro/prefer-class-list-directive": "warn",
    // Astro frontmatter allows top-level `return` (e.g. Astro.redirect). The
    // typescript-eslint rule walks for an enclosing function and crashes when
    // there is none, so it is incompatible with .astro pages — disable it here.
    "@typescript-eslint/no-misused-promises": "off",
  },
});

// Repo tooling in scripts/ runs on Node, not in the browser or the Worker, and
// talks to the developer on stdout. Give it Node globals and let it log.
const nodeScriptsConfig = tseslint.config({
  files: ["scripts/**/*.{js,mjs,ts}"],
  languageOptions: {
    globals: { process: "readonly", console: "readonly" },
  },
  rules: {
    "no-console": "off",
  },
});

export default tseslint.config(
  includeIgnoreFile(gitignorePath),
  // Claude Code agent tooling (hooks, skills, commands) in .claude/ and .agents/ is not application
  // source and is not part of any tsconfig project — exclude it from the
  // type-checked lint pass. `**/.claude/**` so nested package dirs (e.g.
  // packages/code-reviewer/.claude/**) are covered too.
  // .dependency-cruiser.cjs is a dotfile, which tsconfig's `**/*` include
  // does not match, so the type-aware parser can't find its project — ignore.
  // `.ai/**` holds agent-pipeline tooling (test-env scripts, QA helpers), not
  // application source. The type-aware config cannot parse files outside the TS
  // project, and pulling them into tsconfig would widen the app's project for
  // scripts that never ship.
  { ignores: ["**/.claude/**", "**/.agents/**", "**/.ai/**", ".dependency-cruiser.cjs"] },
  baseConfig,
  reactConfig,
  eslintPluginAstro.configs["flat/recommended"],
  ...eslintPluginAstro.configs["flat/jsx-a11y-recommended"],
  astroConfig,
  nodeScriptsConfig,
  eslintPluginPrettier,
);
