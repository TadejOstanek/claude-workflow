# workflow

A resumable, multi-agent development workflow for Claude Code.
It walks a feature, refactor or bug fix through a few stages, hands off between them through files in `.workflow/`, and asks you only where a decision is yours.

The unit of work is a change, which is one PR.
Bigger work is an epic, which `/workflow:arch` breaks into several changes.

## Two kinds of change

Each change is specified one of two ways, chosen per change as its `spec` in `state.json`, and an epic can mix both.

An `acceptance` change is specified by acceptance tests that people write, in a repo that has an acceptance-test suite.
It's for anything with behaviour a user can observe.
`spec.md` only lists the change's scenarios and points at their test cases, and the change is built test-first, one scenario at a time.
The workflow finds the repo's own acceptance-test skills and follows them, and never edits a test case.

A `doc` change is specified by `spec.md`'s acceptance criteria and built in one go from an up-front code design.
It's for work with no behaviour a user can observe, such as a refactor or plumbing, and for repos without acceptance tests.

`/workflow:start` proposes the kind, and you confirm it.

## Stages

| Stage | Command | Acceptance change | Doc change |
|------|------|-----|--------|
| Propose | `/workflow:propose` | brainstorm the scenarios and domain words with you; you write the test cases; `spec.md` lists them | talk through the why and the acceptance criteria into `spec.md` |
| Architecture | `/workflow:arch` | data model and structural fit, into `architecture.md` (skippable) | same |
| Code design | `/workflow:design` | skipped by default, because the design emerges while iterating | interfaces and test behaviours into `code-design.md`, pressure-tested by the `design-critic` agent |
| Build | `/workflow:atdd-cycle` for acceptance, `/workflow:build` for doc | red → green → refactor per scenario, guided in your session, each green and refactor committed | implement with tests, in the background loop |
| Ship | `/workflow:build` | test and lint, review and draft PR over the whole change, when you ask | test and lint, review and commit, draft PR, in the same loop |

Propose also seeds `references.md`, a running list of the files that matter, which every later stage appends to.
For an epic, `/workflow:arch` first runs once for the whole epic, to capture its intent and break it into changes, and each change then runs the stages above.

The build stages run as subagents: `implementer` writes the code and its unit tests, `test-runner` runs the tests and linters, `reviewer` reviews and commits, and `pr-author` opens the draft PR with its own manual-QA section.

## Use

```
/workflow:start <what you want to build>   # scaffolds .workflow/<feature>/, picks single change or epic and the spec kind
/workflow:start                            # status and the next command
```

An acceptance change:

```
/workflow:propose              # brainstorm the scenarios and domain words; you write the test cases
/workflow:atdd-cycle                # one red → green → refactor cycle for the next unchecked scenario
/workflow:atdd-cycle <test ids>|all #   …or several cycles, one after another
/workflow:atdd-cycle refactor       # another refactor step on top of the latest commit
/workflow:build                     # test/lint, review and the draft PR, over the whole change
```

Each cycle first confirms the scenario fails for the right reason.
The implementer then builds the plumbing and the missing behaviour, with unit tests, running the scenario until it passes, and the test-runner checks it with the unit tests and linters.
The green step is committed together with your test case.
By default the refactor step proposes its clean-up and waits for your approval, and it's committed on its own; set `"refactor": "auto"` on the change to stop being asked.
`/workflow:atdd-cycle` reads the repo's deny rules for edits and checks before every commit that no file under them changed, and `/workflow:build` checks the same after the review.
Run `/workflow:propose` again to plan the next scenario.

A doc change:

```
/workflow:propose              # spec.md: why and acceptance criteria
/workflow:arch                 # data model and structural fit (skip if there's none)
/workflow:design               # interfaces and tests → code-design.md
/workflow:build                # the background loop, running every stage not yet done
```

The loop runs in the background (watch it with `/workflows`), loops on test and review failures, and escalates to you only when a decision is needed.
`review` commits when it runs, otherwise `pr` does.
To re-run a stage, set it back to `pending` in `state.json`, and to skip one, set it to `na`; with `review` and `pr` both skipped, the change stays uncommitted.

For an epic, run `/workflow:arch` right after start to break it into changes, then the stages above per change.

Each command re-reads `.workflow/`, so nothing depends on the session.
Once a stage is done, its own command won't run it again, except `/workflow:propose` for an acceptance change, which adds scenarios.
A later stage can still edit an earlier doc in place, after asking you.
Once the review has committed a change, treat it as landed and make further fixes outside the workflow.

## Models

Each subagent role has a model and an optional effort.
The defaults for `code` (implementer), `run` (test-runner), `review` (reviewer) and `pr` (pr-author) live in `config/default-models.json`: sonnet, haiku, opus and sonnet.
When a change is first scoped, they're copied into its `state.json` as `models`, where you can edit them for that change.
`design-critic` has no default and inherits the session's model.

## Install (local / private)

```bash
claude plugin marketplace add /Users/tadej.ostanek/dev/claude-workflow
claude plugin install workflow@claude-workflow
```

Or add to `~/.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "claude-workflow": { "source": { "source": "url", "url": "file:///Users/tadej.ostanek/dev/claude-workflow/.claude-plugin" } }
  },
  "enabledPlugins": { "workflow@claude-workflow": true }
}
```

## Reviewing a PR (standalone)

Separate from the change pipeline, `/workflow:review-pr <PR link or number>` reviews **any** GitHub PR — typically a
coworker's — with special attention to whether the code actually satisfies its spec, assembled from whatever's
available: any doc/markdown files the PR changed, its PR description, and text you paste in from the story when
asked. It also runs the full general review (correctness, conventions, concurrency/data-integrity).

```
/workflow:review-pr 1234                    # terminal report
/workflow:review-pr <pr-url> --comment      # …and post the findings back to the PR
/workflow:review-pr 1234 --model sonnet      # agents inherit your session's model; this drops them all to sonnet
```

It checks the PR out into a throwaway git **worktree** (never touching your branch or working tree), fans out
parallel finder agents by dimension, **adversarially verifies** each finding (dropping false positives), dedups, and
prints a severity-ranked report — then removes the worktree. It's **read-only**: the only thing it ever writes is the
optional `--comment`. If nothing spec-like turns up — no docs changed, an empty PR description, and you decline to
paste anything in — the spec dimension is skipped and the rest still runs. This command keeps **no** `.workflow/`
state — it's a one-shot review.

## Working on something small (standalone)

`/workflow:side-task <description>` is for a small change you want to make in parallel with bigger work already in
progress in your current worktree. It forks a fresh worktree off the latest `origin/main`, implements the change
there, skips lint/tests entirely, and opens a PR — never touching your current checkout. It removes the worktree
once the PR is open; on failure it leaves the worktree in place so the work isn't lost. Like `/workflow:review-pr`,
it keeps no `.workflow/` state.

```
/workflow:side-task add a retry to the webhook sender
```

Opening the PR itself is `/workflow:creating-pull-requests` — a generic, repo-agnostic draft-PR workflow that
`/workflow:side-task` falls back to when the target repo doesn't define its own project-level
`creating-pull-requests` skill. It can also be run directly from any branch with commits ready to go out.

```
/workflow:creating-pull-requests
/workflow:creating-pull-requests ready   # open non-draft
```

## Layout (created in the target repo)

```
.workflow/<feature>/
  state.json         # source of truth for resume
  architecture.md    # epic only: intent and the change breakdown
  <NN>-<change>/
    references.md    # append-only list of relevant files and symbols
    spec.md          # acceptance: Why + Scenarios pointing at the test cases; doc: Why + Acceptance Criteria
    architecture.md  # data model and fit, when that stage ran
    code-design.md   # when that stage ran, plus design-critique.md
    implementation.md  test-lint.md  review.md
```

The PR stage writes no file, and `/workflow:build` reports its link.
See the `workflow-conventions` skill for the full contract.

## Notes

- Plugin commands/skills are namespaced under the plugin name (`/workflow:propose`, skill `workflow:specification`);
  agents are `workflow:reviewer` etc. If your Claude Code version surfaces them un-namespaced, adjust accordingly.
- Bundled workflows are launched by registered name (`workflow:workflow-autonomous-loop`, `workflow:pr-review`).
- This repo dogfoods its own process — see `.workflow/build-workflow-plugin/spec.md` for the original acceptance
  contract.
- All workflow agents can invoke `Skill` (target-repo skills, plus `orchestration:lookup`/`investigate`) and
  `codegraph_explore` if a `codegraph` MCP server is configured — both degrade to a no-op where unavailable.
