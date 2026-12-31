# workflow

A reusable, resumable, multi-agent software-development workflow for Claude Code. You enter it to start any
non-trivial feature, refactor, or bug fix; it walks the work through fixed stages with minimal, well-placed human
input, hands off between stages via files, and resumes cleanly after interruptions.

The unit of work is a **change** = one PR. A small piece of work is a single change; bigger work is an **epic**
that `/workflow:arch` breaks into several changes. Every change, technical or behavioral, gets a native `spec.md`
(Why + checkbox Acceptance Criteria).

## The pipeline (per change)

| Stage | Mode | Who | Output |
|------|------|-----|--------|
| Propose | interactive | `/workflow:propose` | `spec.md` (Why + checkbox Acceptance Criteria) — one session, one phase: orient in the code, then talk it through; also seeds `references.md` |
| Architectural design | interactive *(data model & fit; default-on, skippable)* | `/workflow:arch` | `architecture.md` (data-model & structural-fit decisions; an ADR too, if warranted) |
| Code design | interactive (+ adversarial `design-critic` pass; default-on, skippable) | `/workflow:design` | `code-design.md` (interfaces + test behaviors; an ADR too, if warranted), `design-critique.md` |
| Implement | auto (sonnet\*) | `implementer` | code and its tests |
| Test & lint | auto (haiku\*) | `test-runner` | `test-lint.md` |
| Review | auto (opus\*) | `reviewer` | `review.md` (+ commit) |
| Pull request | auto (sonnet\*) | `pr-author` | draft PR incl. its own manual-QA section (link reported by `/workflow:build`) |

\* the default — see "Models" below; editable per change in `state.json`.

Implement → PR runs as one background **Workflow** (launched by `/workflow:build`): isolated subagents, per-stage
models, file-based handoff, failure loops, and escalation back to you only when a decision is genuinely needed.

`/workflow:arch` above is the per-change **data-model & fit** pass (after propose, before code design; runs by
default — skip it when there's genuinely no data model). For an **epic** (multi-change) the same command *also*
runs once up front — before any change — to capture the epic's intent and break the work into changes:

| Architectural design (epic) | interactive | `/workflow:arch` | `architecture.md` (epic intent + the change breakdown; an ADR too, if warranted) |

The epic has no spec of its own — its intent lives in the epic `architecture.md`; each change it spawns is specced
via `/workflow:propose` (and gets its own per-change data-model pass only if it needs one).

## Models (per change, editable)

Every subagent role runs on a model and an optional effort.
Defaults for `code` (`implementer`), `run` (`test-runner`), `review` (`reviewer`) and `pr` (`pr-author`) live in `config/default-models.json`.
`design-critic` has no default and inherits the session's model; add a `design-critic` entry to `models` to force one.
When a change is first scoped (`/workflow:start` for a single change, `/workflow:arch` per change for an epic), the defaults are **copied into the change's `state.json` as `models`**.
Edit it there to override any role for that one change.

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

## Use

```
/workflow:start <what you want to build>   # scaffolds .workflow/<feature>/ ; picks single-change vs epic

# single change:
/workflow:propose                           # orient in the code, then talk it through → spec.md (one session)
/workflow:arch                              # data model & structural fit → architecture.md (default; skip if none)
/workflow:design                            # interfaces + tests → code-design.md
/workflow:build                             # full autonomous loop → review → draft PR (blank/full = resume: skip done stages)
/workflow:build light                       #   …or light: just implement + tests (skip test-run/review/PR)
/workflow:build skip review                 #   …or full minus named stages (only/skip/light = manual control, ignores done)

# epic (multi-change): run /workflow:arch right after start to break it into changes,
# then propose → design → build (review → PR) per change.
```

Each command re-reads `.workflow/`, so stages don't depend on session context. Run `/workflow:start` with no argument
any time to see status and the next command.

`/workflow:build` runs the implementer, which writes the code and its tests, when `build` is selected.
`test-lint`, `review`, and `pr` are optional. **Resume** (`full`/blank) runs everything not yet `done`. `light`/`only`/`skip` are separate manual
controls — they re-run exactly what you name even if it's already done, for ad hoc things like forcing a lone
re-run of `test-lint`. Skip `review` and the change is left uncommitted (or `pr` commits it, rewriting the PR
body).

### Iterating (going back a step)

Once a stage is `done`, its own command won't repeat it — `/workflow:propose`, `/workflow:arch`, and
`/workflow:design` each stop if asked to redo an already-`done` stage. An earlier doc can still change after that,
but only in place, by whichever later stage is actively running — e.g. a `/workflow:design` conversation that
surfaces a data-model problem edits `architecture.md` directly, but only after telling you and getting your
confirmation. There's no separate redo command and nothing else gets invalidated.

Once `review` has cleanly committed the code, treat the change as landed — a one-way street; any further fix
belongs outside this workflow.

## Acceptance changes

A change is specified in one of two ways, chosen per change as its `spec` in `state.json`, and an epic can mix both.
A `doc` change is specified by `spec.md`'s acceptance criteria and built in one go, as described above.
It's for work with no behaviour a user can observe, such as a refactor or plumbing, and for repos without acceptance tests.
An `acceptance` change is specified by acceptance tests that people write, in a repo that has an acceptance-test suite.
The workflow finds the repo's own acceptance-test skills and follows them, and never edits a test case.

An acceptance change is built test-first, one scenario at a time, and code design is skipped by default because most of the design is discovered along the way.

```
/workflow:propose              # brainstorm the scenarios and domain words; you write the test cases
/workflow:build                # one red → green → refactor cycle for the next unchecked scenario
/workflow:build <test ids>|all #   …or several cycles, one after another
/workflow:build auto           #   …and refactor without asking first
/workflow:build refactor       # another refactor step on top of the latest commit
/workflow:build finish         # test/lint, review and the draft PR, over the whole change
```

`/workflow:build` guides each cycle from your session, spawning the test-runner and implementer as subagents, so you see every step.
Each cycle confirms the scenario fails for the right reason, then builds the plumbing and the missing behaviour, with unit tests, until it passes.
The green step is committed together with your test case.
By default the refactor step proposes its clean-up and waits for your approval, and it's committed on its own.
Set `"refactor": "auto"` on the change to stop being asked.
`/workflow:build` reads the repo's deny rules for edits, and before every commit it checks that no file under them changed.
Run `/workflow:propose` again to plan the next scenario, and `/workflow:build finish` when the change is complete, which is the only time a PR opens.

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
.workflow/<feature>/                  # planning + execution state (this engine)
  state.json  architecture.md   # top-level architecture.md is epic-only (epic intent + change breakdown)
  <NN>-<change>/  references.md  spec.md  architecture.md  code-design.md  design-critique.md  implementation.md  test-lint.md  review.md
                  # references.md = minimal append-only pointer list of relevant files/symbols, seeded by
                  #   propose, appended to by every later stage
                  # spec.md = this workflow's native spec of record — Why + checkbox Acceptance Criteria
                  # per-change architecture.md = data-model & fit (present when the arch stage ran)
                  # design-critique.md = adversarial design-critic findings (present when that pass ran)
```
(The PR stage writes no file — its draft-PR link is reported by `/workflow:build`.)

`state.json` is the source of truth for resume; run `/workflow:start` with no argument for a human-readable status
(mode, current stage, next command). See the `workflow-conventions` skill for the full contract.

## Notes

- Plugin commands/skills are namespaced under the plugin name (`/workflow:propose`, skill `workflow:specification`);
  agents are `workflow:reviewer` etc. If your Claude Code version surfaces them un-namespaced, adjust accordingly.
- Bundled workflows are launched by registered name (`workflow:workflow-autonomous-loop`, `workflow:pr-review`).
- This repo dogfoods its own process — see `.workflow/build-workflow-plugin/spec.md` for the original acceptance
  contract.
- All workflow agents can invoke `Skill` (target-repo skills, plus `orchestration:lookup`/`investigate`) and
  `codegraph_explore` if a `codegraph` MCP server is configured — both degrade to a no-op where unavailable.
