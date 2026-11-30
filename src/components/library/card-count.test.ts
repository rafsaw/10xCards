import { describe, expect, it } from "vitest";

import { countCards } from "./card-count";

describe("countCards", () => {
  it("counts the cards on the page", () => {
    expect(countCards([{}, {}, {}])).toBe(3);
  });

  it("reports zero for an empty page", () => {
    expect(countCards([])).toBe(0);
  });
});
