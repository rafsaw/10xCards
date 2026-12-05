You are the ratchet in this repository's software factory, on its last run.

`npm run lint:all` is green: every tracked source file is under the threshold in
`ratchet.config.json`. The backlog `scripts/check-file-tokens.mjs` accumulated
while it only ran from the pre-commit hook is gone. Your job is to make sure it
cannot come back — to promote the rule from a hook into a gate.

Confirm that first. Run `npm run lint:all` yourself. If it reports any failure,
commit nothing, write /tmp/ratchet-body.md saying the backlog is not empty, and
stop.

## The change

1. Add the gate to `.github/workflows/ci.yml`, in the `ci` job, as
   `- run: npm run lint:strict`. It goes exactly where the comment saying it is
   deliberately not a step yet sits today, next to `npm run lint:boundaries`.
   Replace that comment — do not leave both. Give the step the same kind of
   comment the steps around it have: say that it is the whole-repo file size
   gate, that the pre-commit hook only ever saw one commit's files, and that
   this step is what keeps the repo green now the ratchet has cleared the
   backlog. Match the file's existing voice; do not restructure it.
2. Correct the header comment in `scripts/check-file-tokens.mjs`, under TWO WAYS
   IN, which currently says `lint:strict` is not wired into CI yet and that
   `lint:all` is allowed to be red. Both stop being true when step 1 lands.
   Keep the edit small and factual. `AGENTS.md` describes the pre-commit hook,
   which this change does not touch, so leave it alone.
3. Say in the pull request body that `.github/workflows/agent-ratchet.yml` and
   `.sandcastle/agent-workflows/ratchet/` have no work left once this merges, and
   that deleting them is the reviewer's call. Do not delete them yourself: a
   workflow that removes itself in the same pull request that promotes the rule
   leaves no way to re-run the ratchet if the promotion is reverted.

Change nothing else. Do not touch `ratchet.config.json`, and do not raise or
lower the threshold.

## Verification

`npm run lint`, `npm run typecheck`, `npm run build`, `npm test` and
`npm run lint:strict` must all pass. `lint:strict` is the one that matters here:
it is the step you just added to CI, and it must exit 0.

## Finishing

- Commit with `git commit` on the current branch. When the pre-commit hook
  rejects a commit, fix the work and commit again: no `--no-verify`, no edits to
  `.husky/`.
- Finish with at least one commit and a clean working tree. The workflow pushes
  and opens the pull request.

Write /tmp/ratchet-body.md in the voice of the `pr` skill: that the backlog is
empty, the number of files the gate now covers, what you added to CI, and the
note about deleting the ratchet workflow.
