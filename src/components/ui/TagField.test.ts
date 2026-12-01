import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TagField } from "./TagField";

// Mostly source-level guards (no jsdom/RTL harness in this repo; see primitives.test.ts);
// the limit hint is checked on server-rendered markup instead.
const source = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "TagField.tsx"), "utf8");

const render = (value: string) =>
  renderToStaticMarkup(createElement(TagField, { id: "t", value, onChange: () => undefined }));
const live = (html: string) => [...html.matchAll(/<[^>]*aria-live[^>]*>([^<]*)</g)].map((m) => m[1]);
const hintClasses = (html: string) => /<p id="t-hint" class="([^"]*)"/.exec(html)?.[1].split(" ") ?? [];

describe("TagField", () => {
  it("has a real label bound to the input", () => {
    expect(source).toMatch(/<label htmlFor=\{id\}/);
    expect(source).toContain("Lesson tag (optional)");
  });

  it("caps input at 40 and describes the input with the limit hint", () => {
    const html = render("");
    expect(html).toContain('maxLength="40"');
    expect(html).toContain('aria-describedby="t-hint"');
    expect(html).toContain('<p id="t-hint"');
  });

  it("keeps only the at-limit message in the live region, not the counter", () => {
    const below = render("a".repeat(39));
    expect(below).toContain("39 / 40");
    expect(live(below)).toEqual([""]);

    const at = render("a".repeat(40));
    expect(live(at)).toEqual([" — Tags can be at most 40 characters; the box takes no more."]);
  });

  it("brightens the hint from muted to foreground at the limit", () => {
    const below = hintClasses(render("a".repeat(39)));
    expect(below).toContain("text-muted-foreground");
    expect(below).not.toContain("text-foreground");

    const at = hintClasses(render("a".repeat(40)));
    expect(at).toContain("text-foreground");
    expect(at).not.toContain("text-muted-foreground");
  });

  it("binds a datalist of suggestions to the input", () => {
    expect(source).toMatch(/list=\{listId\}/);
    expect(source).toMatch(/<datalist id=\{listId\}>/);
  });
});
