---
description: Build a change. A doc change runs the background loop (implement with tests, test/lint, review, draft PR); an acceptance change runs red → green → refactor cycles in this session.
argument-hint: [change slug] [full | light | only <stages> | skip <stages>] — stages: build test-lint review pr. Acceptance change: [test ids | all] [auto] | refactor | finish
---

# /workflow:build

This command authorizes running the Workflow tool.
Read `workflow:workflow-conventions` and these references:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md`

If the resolved change's `spec` is `acceptance`, skip sections 1–3 and follow "An acceptance change" at the end instead.

## 1. Resolve the change and what's left
The loop has no filesystem access, so you work all of this out before launching it.
1. Find the active workflow under `.workflow/` from `state.json`.
   Pick the change from `$ARGUMENTS`, else the lowest-`order` change whose `stages.propose` and `stages.design` are `done` and whose later stages aren't all `done`, respecting `depends_on`, where an `na` stage counts as satisfied.
   If propose or design isn't done, point the user to `/workflow:propose` or `/workflow:design` and stop.
   In `single` mode a blank argument picks the sole change even when it's fully built, so `/workflow:build only build` works without a name.
   In `epic` mode name a fully-built change to rebuild it.
2. Choose which stages to run, out of `build` (the implementer, writing the code and its tests), `test-lint`, `review` and `pr`, in that order.
   - Resume (`full` or blank) is the normal case: all stages, minus those already done.
     A stage is done when `state.json` says so or its output file has a `## GATE` with `status: pass`, and `pr` is done when `gh pr view` finds a draft PR.
   - Manual control (`light`, `only <stages>`, `skip <stages>`) runs exactly that selection, without subtracting done stages and even if an earlier stage isn't built.
     `light` is just `build`.

   Pass the selection to the loop as `pendingStages`.
   `review` commits when it runs, otherwise `pr` commits, and with neither the changes stay uncommitted for the user.
   Once `review` has committed a change, redo work outside this workflow rather than landing it again through it.
3. Detect the test runner per the test-runner-detection reference, as a concrete `testCmd` (`peel test` stands in for peel), and set `isPeel` when it's peel.
   If you can't detect one, ask the user, because a null `testCmd` skips test-lint entirely.
   `appDir` is the app or module directory the change lives in (for example `goods`), and `.` only if the change really spans apps, because peel scopes the tests to it.
4. `workdir` is the absolute repo root.
   Provision or verify the change's branch per the git-safety reference before launching, because the loop can't stop to ask.
5. Take `code`, `run`, `review` and `pr` from `change.models` as `models`.

## 2. Launch the loop
Call the Workflow tool with `name: "workflow:workflow-autonomous-loop"` and these `args`, keeping the keys exactly:
```json
{
  "title": "<feature + change title>", "scope": "<change title>",
  "featureDir": "<abs path to .workflow/<feature>/>",
  "phaseDir": "<abs path to the change folder .workflow/<feature>/<NN>-<change>/>",
  "workdir": "<abs repo root>",
  "baseRef": "main", "appDir": "<dir or .>",
  "testCmd": "<detected>", "isPeel": <bool>,
  "pendingStages": ["..."],
  "models": { "code": {"model": "...", "effort": "..."}, "run": {...}, "review": {...}, "pr": {...} }
}
```
Once the call returns a task ID, set the selected stages to `in_progress` in `state.json`, tell the user the loop is running (they can watch it with `/workflows`), and end your turn.
If the launch fails, leave `state.json` as it was.

## 3. When the loop finishes
Check the result against disk: mark each stage that ran `done` only if its output file (`implementation.md`, `test-lint.md`, `review.md`) has a GATE with `status: pass`, otherwise `failed`.
The draft PR link comes from the result.
Tell the user whether the tests passed or were skipped, whether the change was committed, the PR link and any open non-critical findings.
If nothing committed it, remind them to review and commit it themselves.
- On an escalation, set its `returnTo` stage back to `pending`.
  `returnTo: test-lint` means the tests couldn't run, which is an environment problem such as expired credentials or Docker being down, so describe it from `reason` and tell them to re-run `/workflow:build` once it's fixed.
  For any other `returnTo`, say what decision is needed and point to `/workflow:design` or `/workflow:arch`.
- If the tests were skipped, remind them to run them before merging.

Corrections go back through the loop, so don't edit code yourself here.

## An acceptance change
An acceptance change is built one red → green → refactor cycle per scenario, and it opens no PR until the user runs `/workflow:build finish`.
You guide the cycle from this session and spawn its subagents yourself with the Agent tool, using the change's `models`: `run` for `workflow:test-runner` and `code` for `workflow:implementer`.
You commit after each green and each refactor, so the user can follow along and stop at any point.

### A. Resolve
1. Resolve the change as in section 1 step 1, except that only `stages.propose` must be `done`.
2. Read `spec.md`'s Scenarios list and pick what to do from `$ARGUMENTS`:
   - blank: the first unchecked scenario that has a test id;
   - one or more test ids, or `all`: those, or every unchecked scenario with a test id, one cycle each, in list order;
   - `refactor`: only a refactor step (E) on top of the latest commit;
   - `finish`: section G.
   If no unchecked scenario has a test id, tell the user the next step is to write a test case, with `/workflow:propose` to brainstorm it, and stop.
3. The refactor mode is `auto` when `$ARGUMENTS` has `auto`, else the change's `refactor` field in `state.json`, which defaults to `propose`.

### B. Prepare (once per invocation)
1. Resolve the test runner, `appDir`, `workdir` and `models` as in section 1 steps 3 and 5, and set `stages.build` to `in_progress`.
2. Provision or verify the branch as in section 1 step 4.
   The user's uncommitted test cases and domain-language stubs for these scenarios are expected and don't count against a clean tree.
   Show the user any other uncommitted file and let them decide before you go on.
3. Find the protected paths.
   Read `permissions.deny` in the repo's `.claude/settings.json` and `.claude/settings.local.json`, take the patterns of every `Edit(...)` and `Write(...)` rule, and turn each into a git pathspec `:(glob)<pattern>`.
   If there are none, tell the user that nothing will check that the test cases stay untouched, and ask whether to go on.
4. Stage what the user wrote under the protected paths with `git -C <workdir> add -- <pathspecs>`.
   The index then holds their version, so this check prints nothing unless an agent touched a protected path:
   ```bash
   git -C <workdir> diff --name-only -- <pathspecs>; git -C <workdir> ls-files -o --exclude-standard -- <pathspecs>
   ```

### C. Red
Spawn `workflow:test-runner` to run only this scenario by its test id, fix nothing, write no `test-lint.md`, and report whether it ran and how it failed.
- If it passes already, it proves nothing yet, so tell the user and stop.
- If it fails for a reason other than a missing domain-language word body or missing behaviour, such as an import error, a broken fixture or a word that doesn't exist, show the failure and stop.
- If it couldn't run, describe the environment problem and stop.

### D. Green
1. Spawn `workflow:implementer`, telling it that this is an acceptance change and giving it the change folder, `workdir`, `appDir`, whether the repo uses peel, the scenario's test id, the red failure and the protected paths.
   It works outside in and may run the scenario itself until it passes.
2. If it stops with `return-to: scenario`, the scenario looks wrong or needs a change a person must make, so show its reason and let the user decide.
3. Spawn `workflow:test-runner` to run the scenario plus the scoped unit tests and linters for the changed files, and to write `test-lint.md`.
   If something fails, send the failures to the same implementer with SendMessage, so it keeps what it learned, and check again.
   If it isn't converging after a few rounds, stop and show the user where it's stuck.
4. Run the protected-path check.
   If it prints anything, commit nothing, show the user the diff and the new files, and stop.
5. Commit the code, its tests, the drivers and stubs, this scenario's test case and the user's domain-language stubs, and nothing under `.workflow/`.
   Stage new files, then commit with `git commit -- <paths>`, so the test cases of later scenarios stay staged for their own cycles.
   The message says why, in terms of what the scenario does for the user.
6. Tick the scenario in `spec.md` and go to E.

### E. Refactor
1. In `propose` mode, read `git show HEAD` and the newest entry in `implementation.md`, and propose the clean-up in your reply, with why each item is worth it, or say nothing is worth cleaning up.
   The user approves it, changes it, skips it, or lets the implementer choose.
   If they skip it, go to F.
2. Spawn `workflow:implementer` for a refactor step, with the agreed plan or, in `auto` mode, telling it to choose, plus the protected paths and every scenario of the change.
   If it changes nothing, go to F.
3. Check every scenario of the change with the test-runner as in D.3, sending failures back to the implementer.
4. Run the protected-path check as in D.4, then commit the clean-up on its own, with a message that says why.

### F. Next
If more scenarios were picked in A.2, start the next cycle at C.
Otherwise report what was built and committed, and name the next step: write the next test case (with `/workflow:propose` to brainstorm it), or `/workflow:build finish` once every scenario of the change is in.

### G. Finish
1. Every scenario in `spec.md` should be checked and have a test id.
   If some aren't, list them and ask whether to finish anyway.
2. Set `stages.build` to `done`.
3. Resolve the remaining stages as in section 1 step 2's resume mode, out of `test-lint`, `review` and `pr`.
4. Note `git -C <workdir> rev-parse HEAD`, then launch the loop as in section 2 with those `pendingStages`, plus `"specKind": "acceptance"`, `"allScenarios"` and `"protectedPaths"`, and handle its result as in section 3.
5. When it finishes, run `git -C <workdir> diff <noted sha> -- <pathspecs>` and `git -C <workdir> ls-files -o --exclude-standard -- <pathspecs>`, which also catch what the review committed.
   If either prints anything, the review's fixes touched a test case, so tell the user before anything else, with the diff.
