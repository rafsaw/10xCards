import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Source-level guard (no jsdom/RTL harness in this repo; see primitives.test.ts).
const source = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "TagField.tsx"), "utf8");

describe("TagField", () => {
  it("has a real label bound to the input", () => {
    expect(source).toMatch(/<label htmlFor=\{id\}/);
    expect(source).toContain("Lesson tag (optional)");
  });

  // The cap's value (40) is pinned in src/modules/tag-limit/tests; this pins the wiring.
  it("caps input at the tag limit and describes the input with the limit hint", () => {
    expect(source).toMatch(/maxLength=\{limit\.max\}/);
    expect(source).toMatch(/aria-describedby=\{hintId\}/);
    expect(source).toMatch(/<p id=\{hintId\}/);
  });

  it("announces only the at-limit message, not every keystroke's counter", () => {
    expect(source).toMatch(/<span aria-live="polite">\{limit\.message \?/);
    expect(source).not.toMatch(/<p[^>]*aria-live/);
  });

  it("binds a datalist of suggestions to the input", () => {
    expect(source).toMatch(/list=\{listId\}/);
    expect(source).toMatch(/<datalist id=\{listId\}>/);
  });
});
