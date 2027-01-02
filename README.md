# workflow

Development workflows for Claude Code, which hand off through files in `.workflow/`, resume in a new session, and ask you only where a decision is yours.
There are three, and they share the same agents, skills and conventions:

- `/workflow:one-shot` specifies and designs a change up front, then builds it in one go in the background.
  It's for work with no behaviour a user can observe, such as a refactor or plumbing, and for repos without acceptance tests.
- `/workflow:atdd-cycle` builds a change test-first in a repo with acceptance tests, one scenario at a time: you write each test case, and it builds, commits and refactors until the scenario passes.
- `/workflow:side-task` makes a small change in a separate worktree and opens a PR, without touching your current work.

The unit of work is a change, which is one PR.
For work that spans several PRs, `/workflow:epic` plans the whole thing first and breaks it into changes, each of which then runs as a one-shot change or an ATDD cycle.

## One-shot

```
/workflow:one-shot <what you want to build>   # scaffolds .workflow/<feature>/
/workflow:propose      # spec.md: the why and acceptance criteria
/workflow:arch         # data model and structural fit → architecture.md (skip if there's none)
/workflow:design       # interfaces and test behaviours → code-design.md, pressure-tested by the design-critic agent
/workflow:build        # the background loop: implement and run the tests, a final test and lint check, review and commit, draft PR
/workflow:one-shot     # status and the next command
```

The loop runs in the background (watch it with `/workflows`), loops on test and review failures, and escalates to you only when a decision is needed.
It runs every stage that isn't `done` or `na` in `state.json`: set a stage back to `pending` to re-run it, or to `na` to skip it.
`review` commits when it runs, otherwise `pr` does, and with both skipped the change stays uncommitted.
Once a stage is done its own command won't run it again, but a later stage can edit an earlier doc in place after asking you.
Once the review has committed a change, treat it as landed and make further fixes outside the workflow.
`/workflow:one-shot <what> --tdd` or `/workflow:build --tdd` builds the change with the unit-test TDD loop (see below), working the code design's test behaviours one at a time; if the implementer can't get past the judge, the loop escalates with the block reason.

## ATDD cycle

```
/workflow:atdd-cycle <what you want to build>  # scaffolds the change and brainstorms its first scenario
/workflow:atdd-cycle                           # the next step: build the scenario you wrote, or brainstorm the next one
/workflow:atdd-cycle <test ids>|all            # build several scenarios, one cycle each
/workflow:atdd-cycle plan                      # brainstorm the next scenario even though one is ready
/workflow:atdd-cycle refactor                  # another refactor step on top of the latest commit
/workflow:atdd-cycle finish                    # test and lint, review and the draft PR, over the whole change
/workflow:arch                                 # optional, when a scenario shows the data model needs thinking through
```

Each run either brainstorms the next scenario and its domain words with you, or builds the one you wrote.
Claude never writes a test case: it finds the repo's own acceptance-test skills and follows them.
Building one confirms it fails for the right reason, then the implementer builds the plumbing and the missing behaviour, with unit tests, running the scenario until it passes, and the test-runner checks it with the unit tests and linters.
The green step is committed together with your test case.
By default the refactor step proposes its clean-up and waits for your approval, and it's committed on its own; set `"refactor": "auto"` on the change to stop being asked.
Before every commit it checks, against the repo's deny rules for edits, that no agent changed a test case.
The draft PR opens only when you run `finish`.
`--tdd` on a run turns on the unit-test TDD loop for its green and refactor steps, and `--inline` does those steps in your session instead of a subagent, so you can watch and step in.
When a delegated implementer can't get past the judge, it stops and the session asks you, and if you allow the edit the session makes it.

## Epic

```
/workflow:epic <what you want to build>   # the epic's intent, architecture and breakdown into changes
/workflow:epic                            # status, with each change's next command
```

Each change in the breakdown is marked `one-shot` or `atdd-cycle`, and you then run it with `/workflow:propose <change>` or `/workflow:atdd-cycle <change>`.

## Models

Each subagent role has a model and an optional effort.
The defaults for `code` (implementer), `run` (test-runner), `review` (reviewer) and `pr` (pr-author) live in `config/default-models.json`: sonnet, haiku, opus and sonnet.
When a change is first scoped, they're copied into its `state.json` as `models`, where you can edit them for that change.
`design-critic` has no default and inherits the session's model.
The TDD judge's model is the `judge` role in the same file, haiku by default, and a repo's `workflow-tdd.json` can override it.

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

Separate from the change pipeline, `/workflow:review-pr <PR link or number>` reviews **any** GitHub PR, typically a coworker's.
You choose the dimensions it reviews along, and it reviews each one against the repo's own guides where they exist.

A dimension is a lens on the diff, and it can carry guides: the repo's own rules for that lens.
The generic dimensions are spec-satisfaction, correctness, conventions, testing and security.
Spec-satisfaction is assembled from whatever is available: doc or markdown files the PR changed, its description, the Shortcut stories it links (read through the `short` CLI), and text you paste when no story could be read.
The repo's guides (skills with their `paths` and `when_to_use`, `.claude/review-guides/`, ADRs) either attach to a generic dimension or add one of their own, such as acceptance-tests, concurrency or readability.
Each guide belongs to one dimension.
Guides are read as they are on the PR branch, so a rule the PR adds applies to it.
A guide the PR changes is flagged in the report, because a human should check those changes by hand.

```
/workflow:review-pr 1234                    # terminal report
/workflow:review-pr <pr-url> --comment      # …and post the findings back to the PR
/workflow:review-pr 1234 --model sonnet      # agents inherit your session's model; this drops them all to sonnet
```

The flow has two steps that involve you.
A cheap routing step shows which guides it found and which dimension each belongs to.
You then pick the dimensions to run, and nothing expensive starts before that.

It checks the PR out into a throwaway git **worktree** (never touching your branch or working tree).
It fans out one finder per chosen dimension, **adversarially verifies** each finding (dropping false positives), dedups, and prints a severity-ranked report.
Findings from a guide dimension must cite the rule they apply, and the verifier checks that the rule exists.
The report lists the dimensions that ran with their guides, so you can tell repo-specific review from generic review.
Then it removes the worktree.
It's **read-only**: the only thing it ever writes is the optional `--comment`.
If nothing spec-like turns up (no docs changed, an empty PR description, and you decline to paste anything in), spec-satisfaction isn't offered.
This command keeps **no** `.workflow/` state, so it's a one-shot review.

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

## Unit-test TDD (standalone)

`/workflow:tdd on` turns on a red → green → refactor loop at the unit-test level for the current session, for example to practise TDD and learn from it.
A `PreToolUse` hook sends each edit to a file in scope, with the editor's recent tool calls and results, to an LLM judge through `claude -p`.
The judge blocks an edit that breaks the rules in the `unit-tdd` skill, such as production code before a test has been seen failing on an assertion, or two new tests in one write.
The agent reads the reason and corrects course, and you can overrule a block by telling it to allow the edit.
It holds for the session and every subagent it spawns, and costs nothing in sessions that don't turn it on.
The one-shot build and a delegated ATDD step turn it on for their subagents only, so your own edits in the session aren't judged meanwhile.

```
/workflow:tdd on    # turn it on, offering to create workflow-tdd.json if the repo has none
/workflow:tdd off   # stop judging edits
/workflow:tdd       # whether it's on, and the scope
```

The scope lives in `workflow-tdd.json` at the repo root, which is personal, so add it to your global gitignore:

```json
{
  "files": ["**/*.py", "!**/migrations/**", "!acceptance/**"],
  "rules": "Project rules the judge adds, such as how this repo's test-runner reports a run."
}
```

`model`, `maxEvents`, `maxContentChars`, `timeoutSeconds` and `debug` are optional, and with `debug` each verdict is logged to `/tmp/claude-workflow-tdd/<session id>.log`.
Without the file the hook judges nothing.
The hook needs only `python3` and the `claude` CLI.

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
- All workflow agents can invoke `Skill` (target-repo skills) and
  `codegraph_explore` if a `codegraph` MCP server is configured — both degrade to a no-op where unavailable.
