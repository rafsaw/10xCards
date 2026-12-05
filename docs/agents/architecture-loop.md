# The architecture loop

A loop in the software factory that turns the codebase itself into tickets. Each run looks for **deepening opportunities**, refactors that turn shallow modules into deep ones, and files the strongest as issues labelled `arch-candidate`. A human reviews every one of them. The loop never starts the implementer on its own.

There can be several **variants** of the loop, one workflow each. Only one is on at a time.

| Variant id                                | Workflow                                             | What it runs                                                                                                                                                    |
| ----------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `improve-codebase-architecture`           | `.github/workflows/agent-architecture.yml`           | the `improve-codebase-architecture` skill, unattended (no HTML, no grilling)                                                                                    |
| `improve-codebase-architecture-implement` | `.github/workflows/agent-architecture-implement.yml` | the same skill, plus a verdict per candidate; ready ones go straight to the implementer. See [architecture-loop-implement.md](./architecture-loop-implement.md) |

Every setting lives in `architecture-loop.config.json` at the repo root.

## One run

1. **Trigger.** A human presses _Run workflow_ (`workflow_dispatch`). There is no clock yet; see [The schedule](#the-schedule).
2. **Gate.** The run stops, green and having done nothing, when any of these holds:
   - `activeVariant` is not this workflow's variant id;
   - **more than** `maxOpenCandidates` issues are open with `arch-candidate`. That is the brake: when humans are not keeping up, the queue gets no longer.
3. **Scan.** The run lists every open `arch-candidate` issue, and the 100 most recently closed, with comments from people with write access. The agent runs the skill over the codebase with that list in hand, so it does not re-suggest what is queued, done or rejected. It returns candidates as structured output. It holds no write token.
4. **File.** A job with no agent checks the candidates. It drops every one weaker than the variant's `minStrength` and every title that an `arch-candidate` issue already has, keeps the strongest `maxNewIssuesPerRun`, and opens one issue per survivor. Filing nothing is a normal outcome.

Two runs never overlap. Every variant shares the concurrency group `agent-architecture`, and a queued run waits, then counts again.

## Reviewing a candidate

Each issue states the strength, the files, the problem, the solution and the benefits. Do one of these:

- **Close it** if it is not worth doing, and say why in a comment. The next run reads closed candidates and their comments, and does not suggest that candidate again or a rewording of it. Close as _not planned_ for a rejection, as _duplicate_ for a repeat.
- **Label it `agent:implement`** to hand it to the implementer (`agent-implement.yml`), which opens a draft PR that then goes to the reviewer as usual. Add `agent:explore` first if you want the explorer to read it before anyone builds it.

Your review is the only path from this loop to code.

## Turning it on and off

| You want                             | Change                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------- |
| Manual runs only (the current state) | `"activeVariant": "<variant id>"` in `architecture-loop.config.json`       |
| The loop off entirely                | `"activeVariant": "off"` in `architecture-loop.config.json`                |
| Another variant instead of this one  | `"activeVariant": "<other variant id>"` in `architecture-loop.config.json` |
| Runs on a clock as well              | uncomment the `cron:` line in the variant's workflow; see below            |

A change takes effect once it is merged to `main`, because _Run workflow_ and the clock both use the default branch's copy of each file. While a variant is not active, its workflow refuses manual runs too.

To stop the workflow cold, without a commit, run `gh workflow disable agent-architecture.yml` (and `enable` to undo it). Use this for emergencies; the config is the switch you normally use.

### The schedule

There is no clock now, so no run starts unless a human starts it. Actions reads cron only from the workflow file, before any step runs, so the schedule cannot be a config value. Instead, the `cron:` line in the variant's workflow is the schedule setting, and it is commented out.

To switch the schedule on, edit the `on:` block of `.github/workflows/agent-architecture.yml` and uncomment the two lines:

```yaml
on:
  schedule:
    - cron: "41 5 * * 1"
  workflow_dispatch:
```

Merge the change to `main`. As written, the workflow then runs on Mondays at 05:41 UTC.

To change when it runs, edit the cron expression. Its five fields are `minute hour day-of-month month day-of-week`, all in UTC, with Sunday as `0`. Some examples:

- `"41 5 * * 1,4"`: Mondays and Thursdays at 05:41.
- `"41 5 * * *"`: every day at 05:41.
- `"17 22 1 * *"`: on the 1st of each month at 22:17.

Pick a minute other than `:00`, because scheduled runs pile up at the top of the hour and start late.

A run the clock starts goes through the same gate as a manual run. It does nothing unless its variant is `activeVariant` and the queue is at or under `maxOpenCandidates`. If you switch variants, move the uncommented cron line to the new variant's workflow too. Otherwise the old variant's clock keeps waking up and stopping at the gate.

To switch the schedule off again, comment the two lines back out.

GitHub pauses scheduled workflows in a public repo after 60 days with no commits. If the clock goes quiet, re-enable it from the Actions tab.

## How strict the selection is

- `variants.<id>.minStrength`: the weakest strength that may become an issue, either `strong`, `worth-exploring` or `speculative`. The prompt tells the agent this bar, and the file job enforces it. An agent that grades leniently still cannot file below it.
- `variants.<id>.maxNewIssuesPerRun`: the cap on issues per run.
- `maxOpenCandidates`: the stop threshold. It is shared because every variant files into the same `arch-candidate` queue.

The prompt (`.sandcastle/agent-workflows/architecture/prompt.md`) defines what earns `strong`. To make the selection stricter than `strong` alone, tighten that definition.

## Adding a variant

1. Copy `.github/workflows/agent-architecture.yml` to a new file. Change its `name:` and its `VARIANT` id, and point its scan step at the new agent.
2. Keep the gate, the `agent-architecture` concurrency group and the file job. The gate gives you the switch and the brake. The file job gives you the strength filter and the issue format. The `<!-- arch-candidate:variant=<id> -->` marker tells you which variant filed an issue.
3. Add `variants.<new id>` (`workflow`, `minStrength`, `maxNewIssuesPerRun`) to the config, and a row to the table at the top of this file.
4. Flip `activeVariant` when you want the new variant on. Only one variant runs at a time, because only one id fits in that field.

## What it needs

- `secrets.CLAUDE_CODE_OAUTH_TOKEN`, the agent's auth token.
- Nothing else. The built-in `GITHUB_TOKEN` reads the issues and opens new ones. `FACTORY_PAT` is not used, because the step after this loop is a human, not another workflow. Issues show up as opened by `github-actions[bot]`.
- The `arch-candidate` label is created on first use.
