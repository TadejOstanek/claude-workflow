---
description: Build a one-shot change in the background loop: implement with tests, test/lint, review and commit, draft PR.
argument-hint: [change slug] [--tdd]
---

# /workflow:build

This command authorizes running the Workflow tool.
Read `workflow:workflow-conventions` and these references:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md`

## 1. Resolve the change and what's left
The loop has no filesystem access, so you work all of this out before launching it.
1. Find the active workflow under `.workflow/` from `state.json`.
   Pick the change from `$ARGUMENTS`, else the lowest-`order` change whose `stages.propose` and `stages.design` are `done` and whose later stages aren't all `done`, respecting `depends_on`, where an `na` stage counts as satisfied.
   If its `flow` is `atdd-cycle`, point the user to `/workflow:atdd-cycle finish` and stop.
   If propose or design isn't done, point the user to `/workflow:propose` or `/workflow:design` and stop.
2. The stages to run are those of `build` (the implementer, writing the code and its tests and running them until green), `test-lint` (the final independent test and lint run), `review` and `pr` that are neither `done` nor `na` in `state.json`, in that order.
   Pass them to the loop as `pendingStages`.
   The user steers a run by editing `state.json`: `pending` re-runs a stage, and `na` skips it.
   `review` commits when it runs, otherwise `pr` commits, and with neither the changes stay uncommitted for the user.
   Once `review` has committed a change, redo work outside this workflow rather than landing it again through it.
3. Detect the test runner per the test-runner-detection reference, as a concrete `testCmd` (`peel test` stands in for peel), and set `isPeel` when it's peel.
   If you can't detect one, ask the user, because a null `testCmd` means the implementer runs no tests and test-lint is skipped.
   `appDir` is the app or module directory the change lives in (for example `goods`), and `.` only if the change really spans apps, because peel scopes the tests to it.
4. `workdir` is the absolute repo root.
   Provision or verify the change's branch per the git-safety reference before launching, because the loop can't stop to ask.
5. Take `code`, `run`, `review` and `pr` from `change.models` as `models`.
6. TDD is on when `$ARGUMENTS` has `--tdd` or the change's `tdd` is `true`, and `--tdd` sets `tdd` to `true` in `state.json`.
   With TDD on, check for `workflow-tdd.json` at the repo root, and if it's missing, propose one and write it as `/workflow:tdd on` describes, because without it nothing is judged.
   Then run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge on --subagents-only`, so the loop's agents are judged but the user's own edits in this session meanwhile are not, and pass `"tdd": true` to the loop.

## 2. Launch the loop
Call the Workflow tool with `name: "workflow:workflow-autonomous-loop"` and these `args`, keeping the keys exactly:
```json
{
  "title": "<feature + change title>", "scope": "<change title>",
  "featureDir": "<abs path to .workflow/<feature>/>",
  "phaseDir": "<abs path to the change folder .workflow/<feature>/<NN>-<change>/>",
  "workdir": "<abs repo root>",
  "baseRef": "main", "appDir": "<dir or .>",
  "testCmd": "<detected>", "isPeel": <bool>, "tdd": <bool>,
  "pendingStages": ["..."],
  "models": { "code": {"model": "...", "effort": "..."}, "run": {...}, "review": {...}, "pr": {...} }
}
```
Once the call returns a task ID, set the selected stages to `in_progress` in `state.json`, tell the user the loop is running (they can watch it with `/workflows`), and end your turn.
If the launch fails, leave `state.json` as it was.

## 3. When the loop finishes
With TDD on, first run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge off`.
Check the result against disk: mark each stage that ran `done` only if its output file (`implementation.md`, `test-lint.md`, `review.md`) has a GATE with `status: pass`, otherwise `failed`.
The draft PR link comes from the result.
Tell the user whether the tests passed or were skipped, whether the change was committed, the PR link and any open non-critical findings.
If nothing committed it, remind them to review and commit it themselves.
- On an escalation, set its `returnTo` stage back to `pending`.
  `returnTo: test-lint` means the tests couldn't run, which is an environment problem such as expired credentials or Docker being down, so describe it from `reason` and tell them to re-run `/workflow:build` once it's fixed.
  `returnTo: tdd` means the TDD judge blocked an edit the implementer couldn't see how to comply with, so show the block reason from `reason` and ask whether the code design needs changing or the build should re-run without `tdd`.
  For any other `returnTo`, say what decision is needed and point to `/workflow:design` or `/workflow:arch`.
- If the tests were skipped, remind them to run them before merging.


Corrections go back through the loop, so don't edit code yourself here.
