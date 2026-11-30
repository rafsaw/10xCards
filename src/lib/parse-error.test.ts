import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseErrorBody } from "@/lib/parse-error";
import { reportError } from "@/lib/observability";

// The seam is mocked so we assert the *contract* (it gets called with the
// swallowed exception), not its dev/no-op transport. The factory also lets this
// suite reference `@/lib/observability` before the module exists (Phase B GREEN
// creates it).
vi.mock("@/lib/observability", () => ({ reportError: vi.fn() }));

// Characterization coverage for the shared error-body parser (Phase A). We stub
// ONLY the parts of `Response` the parser touches (`json`), via a `Partial<Response>`
// cast — mirroring the fetch-stub harness in `openrouter.test.ts`.
//
// Oracle discipline: every fixture is hand-authored with a known shape, and every
// expected value is written out by hand here — never lifted from parseErrorBody.
//
// The generic default below is the literal the parser falls back to when no usable
// `message` field is present. It is hand-asserted, not derived.
const GENERIC = "Something went wrong. Please try again.";

/** A response whose `.json()` resolves to the given (hand-authored) body. */
function jsonBody(body: unknown): Response {
  return { json: () => Promise.resolve(body) } as unknown as Response;
}

// The `reportError` mock is module-level, so a call in one test would otherwise
// leak into the next. Clearing it per test is what lets a test assert the seam
// was *not* called — see the `null` body case below.
beforeEach(() => {
  vi.clearAllMocks();
});

describe("parseErrorBody — pins the already-correct paths", () => {
  it("returns code and message from a full valid error body", async () => {
    const result = await parseErrorBody(jsonBody({ error: "db_error", message: "Could not save the change." }));
    expect(result).toEqual({ code: "db_error", message: "Could not save the change." });
  });

  it("falls back to the generic message when `message` is absent", async () => {
    const result = await parseErrorBody(jsonBody({ error: "not_found" }));
    expect(result).toEqual({ code: "not_found", message: GENERIC });
  });

  it("falls back to code `unknown` when `error` is absent", async () => {
    const result = await parseErrorBody(jsonBody({ message: "Boom" }));
    expect(result).toEqual({ code: "unknown", message: "Boom" });
  });

  it("ignores non-string `error` / `message` fields and uses both fallbacks", async () => {
    const result = await parseErrorBody(jsonBody({ error: 42, message: false }));
    expect(result).toEqual({ code: "unknown", message: GENERIC });
  });

  // `message: false` above is *falsy*, so it cannot tell `typeof rawMessage === "string"`
  // apart from the truthiness check that follows it. These fixtures are truthy and
  // non-string: only the `typeof` guard keeps them out of the user-facing message.
  it.each([
    { label: "a number", message: 42 },
    { label: "an object", message: { text: "nested" } },
    { label: "an array", message: ["a", "b"] },
    { label: "boolean true", message: true },
  ])("keeps the generic message when `message` is $label (truthy, not a string)", async ({ message }) => {
    const result = await parseErrorBody(jsonBody({ error: "db_error", message }));
    expect(result).toEqual({ code: "db_error", message: GENERIC });
  });

  // Same gap one field up: a truthy non-string `error` must not become the code.
  it.each([
    { label: "a number", error: 42 },
    { label: "an object", error: { code: "nested" } },
  ])("falls back to code `unknown` when `error` is $label (truthy, not a string)", async ({ error }) => {
    const result = await parseErrorBody(jsonBody({ error, message: "Boom" }));
    expect(result).toEqual({ code: "unknown", message: "Boom" });
  });

  it("treats an empty-string `message` as absent (keeps the generic) while honoring code", async () => {
    const result = await parseErrorBody(jsonBody({ error: "bad_request", message: "" }));
    expect(result).toEqual({ code: "bad_request", message: GENERIC });
  });

  // ACCEPTED SURVIVING MUTANT (`typeof body === "object"` → `true`, parse-error.ts:21).
  // No fixture this suite could author kills it, and that is a fact about the contract,
  // not a hole in the tests: `response.json()` resolves to a JSON value, and every truthy
  // non-object JSON value (a non-empty string, a non-zero number, `true`) has no `.error`
  // or `.message` own property — so skipping the branch and entering it give the same two
  // fallbacks. Only a non-JSON value with those properties, such as a function, separates
  // them, and `Response.json()` cannot produce one. The `typeof` check is defence in depth
  // against a hand-rolled `json()`; that is deliberately unspecified behaviour, so the
  // mutant stands rather than being killed by a fixture that pins a shape we never receive.
  it("uses both fallbacks when the body is not an object", async () => {
    const result = await parseErrorBody(jsonBody("just a string"));
    expect(result).toEqual({ code: "unknown", message: GENERIC });
  });

  // `null` is valid JSON, and `typeof null === "object"` — so the leading `body &&`
  // is the only thing standing between the parser and a TypeError on `null.error`.
  // Asserting that the seam stays silent is the point: without the guard the throw
  // lands in the `catch`, which returns the same fallback but *does* report. The
  // result alone therefore cannot pin this; the absence of a report can.
  it("treats a `null` body as absent: both fallbacks, and nothing reported", async () => {
    const result = await parseErrorBody(jsonBody(null));
    expect(result).toEqual({ code: "unknown", message: GENERIC });
    expect(reportError).not.toHaveBeenCalled();
  });

  it("treats a `0` body as absent: both fallbacks, and nothing reported", async () => {
    const result = await parseErrorBody(jsonBody(0));
    expect(result).toEqual({ code: "unknown", message: GENERIC });
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe("parseErrorBody — reports the swallowed exception (Phase B regression guard)", () => {
  // A response whose `.json()` rejects = the non-JSON error body that the old bare
  // `catch {}` discarded silently. The fix must surface that throw through the seam
  // while keeping the user-facing fallback intact.
  function rejectingBody(err: Error): Response {
    return { json: () => Promise.reject(err) } as unknown as Response;
  }

  it("calls reportError with the thrown error and context, but still returns the generic fallback", async () => {
    const parseFailure = new SyntaxError("Unexpected token < in JSON");
    const result = await parseErrorBody(rejectingBody(parseFailure));

    // User-facing behavior is unchanged: the generic fallback is still returned.
    expect(result).toEqual({ code: "unknown", message: GENERIC });

    // But the previously-swallowed exception is now observable through the seam.
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(parseFailure, { where: "parseErrorBody" });
  });
});
