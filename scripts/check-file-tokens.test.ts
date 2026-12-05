import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The ratchet task (.github/workflows/agent-ratchet.yml) runs unattended and
// branches on this script's `--all --json` output: which file it fixes, whether
// the backlog is empty, and whether the fix it just made actually turned the
// ratchet. So the output is a contract, and these tests are what pin it.
//
// Each case builds a throwaway git repository with its own ratchet.config.json
// and a copy of the script, because `--all` reads `git ls-files` and the
// threshold from the config next to the script. Nothing here touches this repo.

const SCRIPT_SOURCE = resolve(import.meta.dirname, "check-file-tokens.mjs");

let repo: string;

const script = () => join(repo, "scripts", "check-file-tokens.mjs");

/** A file of exactly `tokens` approximate tokens: the script reads bytes / 4. */
const addFile = (relativePath: string, tokens: number) => {
  const full = join(repo, relativePath);
  mkdirSync(resolve(full, ".."), { recursive: true });
  writeFileSync(full, "x".repeat(tokens * 4));
  execFileSync("git", ["-C", repo, "add", relativePath]);
};

const setConfig = (config: unknown) => {
  writeFileSync(join(repo, "ratchet.config.json"), JSON.stringify(config));
};

const run = (args: string[], env: Record<string, string> = {}) => {
  const result = spawnSync(process.execPath, [script(), ...args], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

interface Report {
  maxTokens: number;
  scanned: number;
  failures: { file: string; tokens: number }[];
}

const report = (args: string[] = [], env: Record<string, string> = {}): Report => {
  const { stdout } = run(["--all", "--json", ...args], env);
  return JSON.parse(stdout) as Report;
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "file-tokens-"));
  execFileSync("git", ["-C", repo, "init", "-q"]);
  mkdirSync(join(repo, "scripts"));
  cpSync(SCRIPT_SOURCE, script());
  setConfig({ maxFileTokens: 100 });
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("the whole-repo report the ratchet reads", () => {
  it("reports an empty backlog, and exits 0, when every file is under the threshold", () => {
    addFile("src/small.ts", 50);

    const { status, stdout } = run(["--all", "--json"]);

    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ maxTokens: 100, scanned: 1, failures: [] });
  });

  it("exits 1 while the backlog is non-empty, so lint:strict can gate CI unchanged", () => {
    addFile("src/big.ts", 200);

    expect(run(["--all", "--json"]).status).toBe(1);
    expect(run(["--all"]).status).toBe(1);
  });

  it("orders failures largest first, which is the order the ratchet fixes them in", () => {
    addFile("src/medium.ts", 150);
    addFile("src/huge.ts", 400);
    addFile("src/slightly-over.ts", 101);
    addFile("src/fine.ts", 10);

    expect(report().failures).toEqual([
      { file: "src/huge.ts", tokens: 400 },
      { file: "src/medium.ts", tokens: 150 },
      { file: "src/slightly-over.ts", tokens: 101 },
    ]);
  });

  it("measures the extensions the pre-commit hook measures, and no others", () => {
    // lint-staged hands the script *.{ts,tsx,astro,css}. If --all scanned a
    // different set, the hook and the gate would enforce different rules and
    // the ratchet could never reach an empty backlog.
    for (const ext of ["ts", "tsx", "astro", "css"]) addFile(`src/in.${ext}`, 200);
    for (const ext of ["mjs", "md", "json", "sql", "snap"]) addFile(`src/out.${ext}`, 200);

    const files = report().failures.map((failure) => failure.file);

    expect(files.sort()).toEqual(["src/in.astro", "src/in.css", "src/in.ts", "src/in.tsx"]);
  });

  it("ignores a file git does not track, so node_modules and build output cannot enter the backlog", () => {
    addFile("src/tracked.ts", 200);
    mkdirSync(join(repo, "dist"));
    writeFileSync(join(repo, "dist", "untracked.ts"), "x".repeat(4000));

    const { scanned, failures } = report();

    expect(scanned).toBe(1);
    expect(failures).toEqual([{ file: "src/tracked.ts", tokens: 200 }]);
  });

  it("is exactly at the threshold, not over it, at the boundary", () => {
    addFile("src/exact.ts", 100);
    addFile("src/one-over.ts", 101);

    expect(report().failures).toEqual([{ file: "src/one-over.ts", tokens: 101 }]);
  });
});

describe("where the threshold comes from", () => {
  it("takes it from ratchet.config.json, so the hook, lint:all and CI agree", () => {
    addFile("src/file.ts", 200);
    setConfig({ maxFileTokens: 500 });

    expect(report()).toMatchObject({ maxTokens: 500, failures: [] });
  });

  it("lets MAX_FILE_TOKENS override the config for one run", () => {
    addFile("src/file.ts", 200);
    setConfig({ maxFileTokens: 500 });

    expect(report([], { MAX_FILE_TOKENS: "100" })).toMatchObject({
      maxTokens: 100,
      failures: [{ file: "src/file.ts", tokens: 200 }],
    });
  });

  it("falls back to 5000 rather than passing everything when the config is unreadable", () => {
    // A broken config must not silently disable the gate. It must also not
    // hard-fail the pre-commit hook of someone who never edited it.
    addFile("src/file.ts", 200);
    writeFileSync(join(repo, "ratchet.config.json"), "{ not json");

    const { status, stdout, stderr } = run(["--all", "--json"]);

    expect(status).toBe(0);
    expect((JSON.parse(stdout) as Report).maxTokens).toBe(5000);
    expect(stderr).toContain("falling back to 5000");
  });

  it("falls back the same way when maxFileTokens is not a positive number", () => {
    addFile("src/file.ts", 200);
    setConfig({ maxFileTokens: "lots" });

    expect(report().maxTokens).toBe(5000);
  });

  it("exits 2 on a MAX_FILE_TOKENS the caller got wrong", () => {
    addFile("src/file.ts", 200);

    expect(run(["--all", "--json"], { MAX_FILE_TOKENS: "nope" }).status).toBe(2);
  });
});

describe("the modes", () => {
  it("still measures only the paths it is given, which is how lint-staged calls it", () => {
    addFile("src/staged.ts", 200);
    addFile("src/unstaged-but-huge.ts", 900);

    const { status, stderr } = run(["src/staged.ts"]);

    expect(status).toBe(1);
    expect(stderr).toContain("src/staged.ts");
    expect(stderr).not.toContain("src/unstaged-but-huge.ts");
    expect(stderr).toContain("staged file(s)");
  });

  it("skips a path that vanished between staging and the run", () => {
    expect(run(["src/deleted.ts"]).status).toBe(0);
  });

  it("obeys SKIP_FILE_SIZE_CHECK, the documented escape hatch", () => {
    addFile("src/big.ts", 900);

    expect(run(["--all", "--json"], { SKIP_FILE_SIZE_CHECK: "1" }).status).toBe(0);
  });

  it("rejects the flag combinations that would mean something ambiguous", () => {
    addFile("src/file.ts", 50);

    // --json without --all: there is no whole-repo report to print.
    expect(run(["--json", "src/file.ts"]).status).toBe(2);
    // --all with paths: which is it, the repo or the paths?
    expect(run(["--all", "src/file.ts"]).status).toBe(2);
  });
});
