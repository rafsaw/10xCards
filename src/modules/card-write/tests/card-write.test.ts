import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { readCardFields, readTag, resolveTag } from "../index";

// Hermetic suite at the module's interface. Every Card-writing endpoint reads its
// body through here, so these cases hold for POST /api/cards, PATCH
// /api/cards/[id] and the Draft insert alike.

/** A client whose only reachable call is the `card_tags` RPC. */
function rpcClient(result: string[] | null | { error: unknown } = []) {
  const response =
    result !== null && !Array.isArray(result) ? { data: null, error: result.error } : { data: result, error: null };
  const rpc = vi.fn().mockResolvedValue(response);
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

const INVALID_CARD = { error: "invalid_card", message: "Both front and back are required." };
const INVALID_TAG = { error: "invalid_tag", message: "Tag must be at most 40 characters." };

describe("readCardFields — front and back", () => {
  it("returns trimmed front and back and leaves an absent tag out", async () => {
    const { client, rpc } = rpcClient();
    const read = await readCardFields({ front: "  Q1  ", back: "\n A1 \t" }, client);
    expect(read).toEqual({ ok: true, value: { front: "Q1", back: "A1", tag: undefined } });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns only front, back and tag, whatever else the body carries", async () => {
    const { client } = rpcClient();
    const read = await readCardFields({ front: "Q", back: "A", user_id: "attacker", status: "draft" }, client);
    expect(read.ok && Object.keys(read.value).sort()).toEqual(["back", "front", "tag"]);
  });

  it.each([
    { name: "empty front", body: { front: "", back: "A1" } },
    { name: "empty back", body: { front: "Q1", back: "" } },
    { name: "whitespace-only front", body: { front: "   ", back: "A1" } },
    { name: "whitespace-only back", body: { front: "Q1", back: "\t\n " } },
    { name: "missing front", body: { back: "A1" } },
    { name: "missing back", body: { front: "Q1" } },
    { name: "non-string front", body: { front: 42, back: "A1" } },
    { name: "non-string back", body: { front: "Q1", back: ["A1"] } },
    { name: "null body", body: null },
    { name: "string body", body: "front" },
  ])("refuses $name with invalid_card", async ({ body }) => {
    const { client, rpc } = rpcClient();
    expect(await readCardFields(body, client)).toEqual({ ok: false, refusal: INVALID_CARD });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an empty front before looking at a bad tag", async () => {
    const { client } = rpcClient();
    const read = await readCardFields({ front: "", back: "A", tag: 5 }, client);
    expect(read).toEqual({ ok: false, refusal: INVALID_CARD });
  });
});

describe("readCardFields — tag", () => {
  const body = (tag: unknown) => ({ front: "Q", back: "A", tag });

  it.each([null, "", "   ", "\t\n"])("clears the tag for %j without calling the RPC", async (blank) => {
    const { client, rpc } = rpcClient(["Lesson 5"]);
    expect(await readCardFields(body(blank), client)).toEqual({
      ok: true,
      value: { front: "Q", back: "A", tag: null },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sets a new tag as typed, trimmed, with internal spacing kept", async () => {
    const { client, rpc } = rpcClient(["Other"]);
    const read = await readCardFields(body("  Lesson  6 "), client);
    expect(read).toEqual({ ok: true, value: { front: "Q", back: "A", tag: "Lesson  6" } });
    expect(rpc).toHaveBeenCalledWith("card_tags");
  });

  it("canonicalises to the user's existing spelling, case-insensitively", async () => {
    const { client } = rpcClient(["Lesson 5", "Other"]);
    const read = await readCardFields(body("lesson 5 "), client);
    expect(read.ok && read.value.tag).toBe("Lesson 5");
  });

  it("takes the earliest-used spelling when variants exist (RPC order)", async () => {
    const { client } = rpcClient(["LESSON 5", "Lesson 5"]);
    const read = await readCardFields(body("lesson 5"), client);
    expect(read.ok && read.value.tag).toBe("LESSON 5");
  });

  it("keeps the typed spelling when the RPC returns no rows", async () => {
    const { client } = rpcClient(null);
    const read = await readCardFields(body("New"), client);
    expect(read.ok && read.value.tag).toBe("New");
  });

  it("accepts 40 characters and refuses 41 with invalid_tag", async () => {
    const { client, rpc } = rpcClient();
    expect((await readCardFields(body("a".repeat(40)), client)).ok).toBe(true);
    rpc.mockClear();
    expect(await readCardFields(body("a".repeat(41)), client)).toEqual({ ok: false, refusal: INVALID_TAG });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("counts the limit after trimming", async () => {
    const { client } = rpcClient();
    expect((await readCardFields(body(`  ${"a".repeat(40)}  `), client)).ok).toBe(true);
  });

  it("counts code points, not UTF-16 units", async () => {
    // "😀" is 2 UTF-16 units but 1 code point, as Postgres char_length counts it.
    const { client } = rpcClient();
    expect(await readCardFields(body("😀".repeat(40)), client)).toEqual({
      ok: true,
      value: { front: "Q", back: "A", tag: "😀".repeat(40) },
    });
    expect(await readCardFields(body("😀".repeat(41)), client)).toEqual({ ok: false, refusal: INVALID_TAG });
  });

  it.each([5, {}, ["Lesson 5"], true])("refuses a non-string tag %j with invalid_tag", async (tag) => {
    const { client } = rpcClient();
    expect(await readCardFields(body(tag), client)).toEqual({ ok: false, refusal: INVALID_TAG });
  });

  it("fails closed with db_error when the card_tags RPC fails", async () => {
    const { client } = rpcClient({ error: { message: "boom" } });
    expect(await readCardFields(body("x"), client)).toEqual({ ok: false, refusal: { error: "db_error" } });
  });
});

describe("readTag then resolveTag — the two-step Draft order", () => {
  it("reads each tag state from the body", () => {
    expect(readTag({})).toEqual({ ok: true, value: { kind: "absent" } });
    expect(readTag({ tag: null })).toEqual({ ok: true, value: { kind: "clear" } });
    expect(readTag({ tag: " Lesson 5 " })).toEqual({ ok: true, value: { kind: "set", tag: "Lesson 5" } });
  });

  it("refuses a bad tag without a client, so nothing expensive runs first", () => {
    expect(readTag({ tag: "t".repeat(41) })).toEqual({ ok: false, refusal: INVALID_TAG });
    expect(readTag({ tag: 7 })).toEqual({ ok: false, refusal: INVALID_TAG });
  });

  it("resolves an absent tag to undefined and a blank one to null, never reading the database", async () => {
    const { client, rpc } = rpcClient(["x"]);
    const absent = readTag({ source: "s" });
    const blank = readTag({ tag: "  " });
    if (!absent.ok || !blank.ok) throw new Error("expected both to validate");
    expect(await resolveTag(absent.value, client)).toEqual({ ok: true, value: undefined });
    expect(await resolveTag(blank.value, client)).toEqual({ ok: true, value: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("canonicalises a set tag once the client exists, and fails closed when the RPC fails", async () => {
    const read = readTag({ tag: " lesson 5 " });
    if (!read.ok) throw new Error("expected the tag to validate");
    expect(await resolveTag(read.value, rpcClient(["Lesson 5"]).client)).toEqual({ ok: true, value: "Lesson 5" });
    expect(await resolveTag(read.value, rpcClient({ error: { message: "boom" } }).client)).toEqual({
      ok: false,
      refusal: { error: "db_error" },
    });
  });
});
