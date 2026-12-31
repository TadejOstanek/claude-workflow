---
description: Build an acceptance change test-first, one red → green → refactor cycle per scenario, guided in this session and committed after each green and each refactor.
argument-hint: [test ids | all] | refactor — blank for the next unchecked scenario
---

# /workflow:atdd-cycle

You guide the cycle from this session and spawn its subagents yourself with the Agent tool, using the change's `models`: `run` for `workflow:test-runner` and `code` for `workflow:implementer`.
You commit after each green and each refactor, so the user can follow along and stop at any point.
No PR opens here: `/workflow:build` ships the change once the user is done.

Read `workflow:workflow-conventions` and these references:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md`

## 1. Resolve
1. Find the active workflow under `.workflow/` from `state.json`, and the lowest-`order` `acceptance` change whose `stages.propose` is `done` and whose `stages.build` isn't, respecting `depends_on`.
   If the change isn't an acceptance change, point the user to `/workflow:build` and stop.
2. Read `spec.md`'s Scenarios list and pick what to do from `$ARGUMENTS`:
   - blank: the first unchecked scenario that has a test id;
   - one or more test ids, or `all`: those, or every unchecked scenario with a test id, one cycle each, in list order;
   - `refactor`: only a refactor step (section 5) on top of the latest commit.
   If no unchecked scenario has a test id, tell the user the next step is to write a test case, with `/workflow:propose` to brainstorm it, and stop.
3. The refactor mode is the change's `refactor` field in `state.json`, which defaults to `propose`.

## 2. Prepare (once per invocation)
1. Detect the test runner per the test-runner-detection reference, and set `isPeel` when it's peel.
   `appDir` is the app or module directory the change lives in, and `workdir` is the absolute repo root.
2. Provision or verify the change's branch per the git-safety reference.
   Show the user any uncommitted file other than their test cases and domain-language stubs, and let them decide before you go on.
3. Find the protected paths and stage the user's version of them, per the git-safety reference.
4. Set `stages.build` to `in_progress`.

## 3. Red
Spawn `workflow:test-runner` to run only this scenario by its test id, fix nothing, write no `test-lint.md`, and report whether it ran and how it failed.
- If it passes already, it proves nothing yet, so tell the user and stop.
- If it fails for a reason other than a missing domain-language word body or missing behaviour, such as an import error, a broken fixture or a word that doesn't exist, show the failure and stop.
- If it couldn't run, describe the environment problem and stop.

## 4. Green
1. Spawn `workflow:implementer`, telling it that this is an acceptance change and giving it the change folder, `workdir`, `appDir`, whether the repo uses peel, the scenario's test id, the red failure and the protected paths.
   It works outside in and may run the scenario itself until it passes.
2. If it stops with `return-to: scenario`, the scenario looks wrong or needs a change a person must make, so show its reason and let the user decide.
3. Spawn `workflow:test-runner` to run the scenario plus the scoped unit tests and linters for the changed files, and to write `test-lint.md`.
   If something fails, send the failures to the same implementer with SendMessage, so it keeps what it learned, and check again.
   If it isn't converging after a few rounds, stop and show the user where it's stuck.
4. Run the protected-path check from the git-safety reference.
   If it prints anything, commit nothing, show the user the diff and the new files, and stop.
5. Commit the code, its tests, the drivers and stubs, this scenario's test case and the user's domain-language stubs, and nothing under `.workflow/`.
   Stage new files, then commit with `git commit -- <paths>`, so the test cases of later scenarios stay staged for their own cycles.
   The message says why, in terms of what the scenario does for the user.
6. Tick the scenario in `spec.md` and go to section 5.

## 5. Refactor
1. In `propose` mode, read `git show HEAD` and the newest entry in `implementation.md`, and propose the clean-up in your reply, with why each item is worth it, or say nothing is worth cleaning up.
   The user approves it, changes it, skips it, or lets the implementer choose.
   If they skip it, go to section 6.
2. Spawn `workflow:implementer` for a refactor step, with the agreed plan or, in `auto` mode, telling it to choose, plus the protected paths and every scenario of the change.
   If it changes nothing, go to section 6.
3. Check every scenario of the change with the test-runner as in 4.3, sending failures back to the implementer.
4. Run the protected-path check as in 4.4, then commit the clean-up on its own, with a message that says why.

## 6. Next
If more scenarios were picked in 1.2, start the next cycle at section 3.
Otherwise report what was built and committed, and name the next step: write the next test case (with `/workflow:propose` to brainstorm it), or `/workflow:build` to review and open the draft PR once every scenario of the change is in.
