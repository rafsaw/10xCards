import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";

// The repo is one npm project: `npm ci` at the root installs everything lint,
// typecheck and Vitest reach. A nested sub-project with its own package.json
// and lockfile (as packages/code-reviewer was) needs a second install that the
// agent runners never do, so its sources fail the root checks there for
// reasons unrelated to the change under test.

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MANIFESTS = new Set(["package.json", "package-lock.json"]);

/** Tracked and untracked-but-not-ignored files, repo-relative. */
function repoFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
}

describe("single npm project", () => {
  it("has no package.json or package-lock.json outside the repo root", () => {
    const nested = repoFiles().filter((rel) => rel.includes("/") && MANIFESTS.has(basename(rel)));

    expect(nested, `nested npm manifests: ${nested.join(", ")}`).toEqual([]);
  });

  it("finds the root manifests, so the scan is reading the repo", () => {
    expect(repoFiles()).toEqual(expect.arrayContaining(["package.json", "package-lock.json"]));
  });
});
