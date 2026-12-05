import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { MAX_TAG_LENGTH, describeTagLimit, listSavedTags } from "./card-tag";

describe("listSavedTags", () => {
  function savedClient(result: { data?: { tag: string | null }[]; error?: unknown }) {
    const calls: unknown[][] = [];
    const chain = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), chain),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), chain),
      not: (...a: unknown[]) => (calls.push(["not", ...a]), chain),
      order: (...a: unknown[]) => (
        calls.push(["order", ...a]),
        Promise.resolve({ data: result.data ?? null, error: result.error ?? null })
      ),
    };
    return { client: { from: (t: string) => (calls.push(["from", t]), chain) } as unknown as SupabaseClient, calls };
  }

  it("queries saved cards only (never drafts) and dedupes in first-used order", async () => {
    const { client, calls } = savedClient({ data: [{ tag: "B" }, { tag: "A" }, { tag: "B" }] });
    await expect(listSavedTags(client)).resolves.toEqual(["B", "A"]);
    expect(calls).toContainEqual(["eq", "status", "saved"]);
    expect(calls).toContainEqual(["not", "tag", "is", null]);
  });

  it("throws on query error", async () => {
    const { client } = savedClient({ error: { message: "x" } });
    await expect(listSavedTags(client)).rejects.toThrow();
  });
});

describe("describeTagLimit", () => {
  it("caps at MAX_TAG_LENGTH, the number the card-write API also validates against", () => {
    expect(MAX_TAG_LENGTH).toBe(40);
  });

  it("shows only a counter while there is room", () => {
    expect(describeTagLimit("")).toEqual({ atLimit: false, counter: "0 / 40", message: null });
    expect(describeTagLimit("a".repeat(39))).toEqual({ atLimit: false, counter: "39 / 40", message: null });
  });

  it("explains why typing stopped once the cap is reached", () => {
    expect(describeTagLimit("a".repeat(40))).toEqual({
      atLimit: true,
      counter: "40 / 40",
      message: "Tags can be at most 40 characters; the box takes no more.",
    });
  });

  it("stays at the limit for a value already past the cap", () => {
    const limit = describeTagLimit("a".repeat(45));
    expect(limit.atLimit).toBe(true);
    expect(limit.counter).toBe("45 / 40");
    expect(limit.message).toBe("Tags can be at most 40 characters; the box takes no more.");
  });

  it("counts UTF-16 units, as the input's maxLength does", () => {
    // "😀" is two UTF-16 units: 20 of them is where the browser stops typing.
    expect(describeTagLimit("😀".repeat(19)).atLimit).toBe(false);
    expect(describeTagLimit("😀".repeat(20)).atLimit).toBe(true);
  });
});
