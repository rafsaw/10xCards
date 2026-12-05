# The architecture loop, implement variant

A variant of [the architecture loop](./architecture-loop.md), with variant id `improve-codebase-architecture-implement` and workflow `.github/workflows/agent-architecture-implement.yml`. It files `arch-candidate` issues just as the base variant does, and it also gives each candidate a verdict: **ready to implement** or **needs a human**. It hands a ready candidate to the implementer straight away. No human sits between the issue and the PR. A human still reads every PR before it merges.

Everything not written here works as [architecture-loop.md](./architecture-loop.md) describes: the gate, the brake, the selection, the settings, the concurrency group.

## One run

1. **Trigger.** A human presses _Run workflow_. The clock is commented out; see [The schedule](#the-schedule).
2. **Gate.** The same gate as the base variant. The run stops, green, unless `activeVariant` is `improve-codebase-architecture-implement` and at most `maxOpenCandidates` issues are open with `arch-candidate`.
3. **Scan.** The same scan, with this variant's agent (`.sandcastle/agent-workflows/architecture-implement/`). It returns a verdict and a reason with each candidate.
4. **File.** The same checks and selection (`minStrength`, titles already taken, at most `maxNewIssuesPerRun`). Then the workflow applies one more rule of its own: `ready` stands only for a `strong` candidate with no ADR conflict. Any other `ready` becomes `needs-human`, and the issue says so. The job opens one issue per survivor, labelled `arch-candidate`, with the verdict and its reason at the top. The marker reads `<!-- arch-candidate:variant=improve-codebase-architecture-implement verdict=<verdict> -->`.
5. **Hand off.** The last step adds `agent:implement` to every ready issue, using `FACTORY_PAT`. Each label starts one run of `agent-implement.yml`, which opens a draft PR and hands it to `agent-review.yml`. The label has to come from `FACTORY_PAT`: a label added with `GITHUB_TOKEN` lands on the issue but starts no workflow.

The prompt lists what earns `ready`. In short: the candidate is `strong` and has no ADR conflict, it leaves no decision open, it touches no surface listed in `BACKWARD_COMPATIBILITY.md`, it needs no migration and no RLS change, it fits one PR, and the existing tests pin the behaviour it must keep.

## Where a human comes in

- **Each PR from the implementer.** The implementer opens it as a draft, and the reviewer marks it ready once it has posted its verdict. A human reviews and merges it. `Closes #<n>` then closes the candidate issue, which leaves the open queue. If you do not want the change, close the PR. Then close the issue as _not planned_ and say why in a comment, so that the next run does not suggest the candidate again.
- **Each needs-human issue.** Handle it as in the base variant: close it with a reason, or label it `agent:implement`.
- **A failed hand-off.** If adding the label fails, the run goes red and names the issue. The issue is open, so add `agent:implement` to it by hand. If an implementer run fails, it labels the issue `agent:blocked` and comments with how to retry.

## The brakes

- `maxOpenCandidates` counts ready issues too, until their PR merges or someone closes them. Unmerged PRs therefore stop the loop just as unread issues do.
- `maxNewIssuesPerRun` also caps how many implementer runs one run can start. With the default settings that is at most 3 PRs per run, all of them `strong`.
- The reviewer agent and the human merge are still there. Nothing this variant does gets to `main` without a human.

## Switching between the variants

Only one variant is on at a time, because `activeVariant` in `architecture-loop.config.json` holds a single id. Both workflows read that field. The variant that is not named stops at its gate, for manual runs and clock runs alike.

| You want                         | `activeVariant`                             |
| -------------------------------- | ------------------------------------------- |
| This variant on                  | `"improve-codebase-architecture-implement"` |
| The base variant on (human gate) | `"improve-codebase-architecture"`           |
| Both off                         | `"off"`                                     |

Merge the change to `main`. Both _Run workflow_ and the clock use the copy of the config on the default branch, so the switch takes effect only after the merge. Then start a run from the workflow of the variant that is on:

```sh
gh workflow run agent-architecture-implement.yml   # this variant
gh workflow run agent-architecture.yml             # the base variant
```

Switching does not touch issues that are already filed. When you switch to the base variant, any ready issue already labelled keeps its implementer run and its PR. Both variants file into the same `arch-candidate` queue and read the same open and closed issues, so neither one suggests what the other has filed.

To stop everything at once without a commit, run `gh workflow disable` on both workflow files.

## The schedule

Neither workflow has a clock yet. Each one has the same commented-out lines in its `on:` block:

```yaml
on:
  # schedule:
  #   - cron: "41 5 * * 1"
  workflow_dispatch:
```

The clock always goes in the workflow of the variant that is on:

- **To start the clock**, uncomment those two lines in the workflow of the active variant, `agent-architecture-implement.yml` or `agent-architecture.yml`, and merge to `main`. As written, it runs on Mondays at 05:41 UTC. To change when, see [The schedule](./architecture-loop.md#the-schedule) in the base doc.
- **When you switch variants with the clock on**, change `activeVariant` and move the uncommented lines to the other workflow in the same PR. Then the clock wakes only the variant that is on. If you leave the lines where they are, the old workflow keeps waking up and stopping at its gate, and the new one never runs on a clock.
- **To stop the clock**, comment the lines back out.

Do not uncomment the lines in both workflows. It does no harm, because the gate stops the inactive variant, but each tick then starts two runs and one of them does nothing.

## What it needs

- `secrets.CLAUDE_CODE_OAUTH_TOKEN`, as for the base variant.
- `secrets.FACTORY_PAT`, the token every other `agent-*` workflow already uses. This variant uses it only in the step that adds `agent:implement`.
- The `arch-candidate` and `agent:implement` labels. The workflow creates them on first use.

## What changes about trust

In the base variant, `agent:implement` on an architecture issue means a collaborator approved it. In this variant an agent applies the label. The agent's inputs are `main` and the `arch-candidate` issues, along with comments on them from people with write access. Only a collaborator can add that label to an issue, but the text of a labelled issue can still steer what gets built. What sits between that text and `main` is the deterministic `ready` rule, the reviewer agent, and the human who merges.
