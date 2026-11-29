import { describe, expect, it } from "vitest";
import { describeCount } from "../index";

// Tests enter the module through an entry point, exactly like any other caller. A
// deep import such as `../lib/impl` is a `tests-through-entrypoints` error — try it
// and run `npm run lint:boundaries` to see the rule bite.

describe("describeCount", () => {
  it("keeps a singular noun singular", () => {
    expect(describeCount(1, "card")).toBe("1 card");
  });

  it("pluralises anything that is not exactly one", () => {
    expect(describeCount(0, "card")).toBe("0 cards");
    expect(describeCount(7, "card")).toBe("7 cards");
  });

  it("uses -es after a sibilant", () => {
    expect(describeCount(2, "batch")).toBe("2 batches");
  });
});
