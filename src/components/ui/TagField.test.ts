import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TagField } from "./TagField";

// Source-level guard (no jsdom/RTL harness in this repo; see primitives.test.ts).
const source = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "TagField.tsx"), "utf8");

describe("TagField", () => {
  it("has a real label bound to the input", () => {
    expect(source).toMatch(/<label htmlFor=\{id\}/);
    expect(source).toContain("Lesson tag (optional)");
  });

  // The cap's value (40) is pinned in src/lib/card-tag.test.ts; this pins the wiring.
  it("caps input at the tag limit and describes the input with the limit hint", () => {
    expect(source).toMatch(/maxLength=\{limit\.max\}/);
    expect(source).toMatch(/aria-describedby=\{hintId\}/);
    expect(source).toMatch(/<p id=\{hintId\}/);
  });

  it("announces only the at-limit message, not every keystroke's counter", () => {
    const render = (value: string) =>
      renderToStaticMarkup(createElement(TagField, { id: "t", value, onChange: () => undefined }));
    const live = (html: string) => [...html.matchAll(/<[^>]*aria-live[^>]*>([^<]*)</g)].map((m) => m[1]);

    const below = render("a".repeat(39));
    expect(below).toContain("39 / 40");
    expect(live(below)).toEqual([""]);

    const at = render("a".repeat(40));
    expect(at).toContain('id="t-hint"');
    expect(at).toContain('aria-describedby="t-hint"');
    // The hint brightens from muted to foreground once typing stops.
    const hintClass = (html: string) => /<p id="t-hint" class="([^"]*)"/.exec(html)?.[1].split(" ");
    expect(hintClass(below)).toEqual(["text-meta", "mt-1", "text-muted-foreground"]);
    expect(hintClass(at)).toEqual(["text-meta", "mt-1", "text-foreground"]);
    expect(live(at)).toEqual([" — Tags can be at most 40 characters; anything longer is cut off."]);
  });

  it("binds a datalist of suggestions to the input", () => {
    expect(source).toMatch(/list=\{listId\}/);
    expect(source).toMatch(/<datalist id=\{listId\}>/);
  });
});
