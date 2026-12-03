import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const layout = readFileSync(fileURLToPath(new URL("Layout.astro", import.meta.url)), "utf8");

describe("Layout tab title", () => {
  it("falls back to the product name, not the starter template's", () => {
    expect(layout).toMatch(/title = "10xCards"/);
    expect(layout).not.toMatch(/Astro Starter/);
  });
});
