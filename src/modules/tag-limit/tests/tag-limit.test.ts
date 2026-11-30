import { describe, expect, it } from "vitest";
import { describeTagLimit } from "../index";

describe("describeTagLimit", () => {
  it("caps at 40, the limit the API enforces", () => {
    expect(describeTagLimit("").max).toBe(40);
  });

  it("shows only a counter while there is room", () => {
    expect(describeTagLimit("")).toEqual({ max: 40, count: 0, atLimit: false, counter: "0/40", message: null });
    expect(describeTagLimit("a".repeat(39))).toEqual({
      max: 40,
      count: 39,
      atLimit: false,
      counter: "39/40",
      message: null,
    });
  });

  it("explains why typing stopped once the cap is reached", () => {
    expect(describeTagLimit("a".repeat(40))).toEqual({
      max: 40,
      count: 40,
      atLimit: true,
      counter: "40/40",
      message: "Tags can be at most 40 characters.",
    });
  });

  it("stays at the limit for a value already past the cap", () => {
    const limit = describeTagLimit("a".repeat(45));
    expect(limit.atLimit).toBe(true);
    expect(limit.counter).toBe("45/40");
    expect(limit.message).toBe("Tags can be at most 40 characters.");
  });

  it("counts UTF-16 units, as the input's maxLength does", () => {
    // "😀" is two UTF-16 units: 20 of them is where the browser stops typing.
    expect(describeTagLimit("😀".repeat(19)).atLimit).toBe(false);
    expect(describeTagLimit("😀".repeat(20)).atLimit).toBe(true);
  });
});
