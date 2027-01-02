---
description: Build a change test-first in a repo with acceptance tests. Each run brainstorms the next scenario with you, or runs a red → green → refactor cycle on the one you wrote, committing each green and refactor; finish reviews it and opens the draft PR.
argument-hint: [what you want to build | change slug] [test ids | all | plan | refactor | finish] [--tdd] [--inline] — blank for the next step
---

# /workflow:atdd-cycle

The loop is: brainstorm a scenario with the user, they write its test case, then red, green and refactor, and back to the next scenario.
You guide it from this session and spawn the subagents yourself with the Agent tool, using the change's `models`: `run` for `workflow:test-runner` and `code` for `workflow:implementer`.
You commit after each green and each refactor, so the user can follow along and stop at any point.
The draft PR opens only when the user runs `finish`.

Read `workflow:workflow-conventions` and these references:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md`

## 1. Resolve
1. Find the `atdd-cycle` changes under `.workflow/` whose `stages.pr` isn't `done`: a change slug in `$ARGUMENTS` names one, and otherwise take the only one, or ask which.
   If there is none and `$ARGUMENTS` describes new work, scaffold it (section 2).
2. Pick the step from the rest of `$ARGUMENTS`:
   - `plan`: brainstorm the next scenario (section 3);
   - one or more test ids, or `all`: those, or every unchecked scenario with a test id, one cycle each, in list order;
   - `refactor`: only a refactor step (section 7) on top of the latest commit;
   - `finish`: section 9;
   - blank: the first unchecked scenario that has a test id, or, when there is none, brainstorm the next one.
3. The refactor mode is the change's `refactor` field, `propose` or `auto`.
4. Two flags shape this run's green and refactor steps:
   - `--tdd` turns on the hook-enforced unit-test TDD loop (the `workflow:unit-tdd` skill), so every edit in the repo's TDD scope is judged;
   - `--inline` has you implement those steps in this session, so the user can watch and step in, instead of delegating them to `workflow:implementer`.

## 2. Scaffold a new change
1. Derive a short kebab-case `<feature-slug>` and get the date with `date +%Y-%m-%d`.
2. Check the repo has an acceptance-test suite: look through the available skills for one about acceptance tests, and for an acceptance-test directory.
   If it hasn't, suggest `/workflow:one-shot`.
3. Write `.workflow/<feature-slug>/state.json` per the schema: `mode:"single"` and one change `slug:"01-<feature-slug>"` with `flow:"atdd-cycle"`, `refactor:"propose"`, `models` copied from `${CLAUDE_PLUGIN_ROOT}/config/default-models.json`, and stages `propose`, `build`, `test-lint`, `review` and `pr` `pending`, with `architecture` and `design` `na`.
4. Go to section 3.

## 3. Brainstorm a scenario
Apply the `workflow:specification` skill's method for an ATDD change.
On the change's first run that means orienting, seeding `references.md` and agreeing the Why; later runs build on what the earlier scenarios taught.
Agree the next scenario, add it to `spec.md`'s Scenarios without a test id, and set `stages.propose` to `done` once `spec.md` has a Why and a scenario.
Then stop: the user writes the test case and its domain-language stubs.
When they come back and say it's written, add its test id after checking the test exists, and run the cycle on it.

## 4. Prepare (once per invocation, before the first cycle)
1. Detect the test runner per the test-runner-detection reference, and set `isPeel` when it's peel.
   `appDir` is the app or module directory the change lives in, and `workdir` is the absolute repo root.
2. Provision or verify the change's branch per the git-safety reference.
   Show the user any uncommitted file other than their test cases and domain-language stubs, and let them decide before you go on.
3. Find the protected paths and stage the user's version of them, per the git-safety reference.
4. Set `stages.build` to `in_progress`.
5. With `--tdd`, check for `workflow-tdd.json` at the repo root, and if it's missing, propose one and write it as `/workflow:tdd on` describes, because without it nothing is judged.
   Then run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge on`, adding `--subagents-only` unless `--inline` is set, so that only the implementer's edits are judged and not yours.

## 5. Red
Spawn `workflow:test-runner` to run only this scenario by its test id, fix nothing, write no `test-lint.md`, and report whether it ran and how it failed.
- If it passes already, it proves nothing yet, so tell the user and stop.
- If it fails for a reason other than a missing domain-language word body or missing behaviour, such as an import error, a broken fixture or a word that doesn't exist, show the failure and stop.
- If it couldn't run, describe the environment problem and stop.

## 6. Green
1. Spawn `workflow:implementer`, telling it that this is an acceptance change, naming the skills `workflow:implementing`, `workflow:acceptance-step` and `workflow:running-tests`, and giving it the change folder, `workdir`, `appDir`, whether the repo uses peel, the scenario's test id, the red failure and the protected paths.
   It works outside in and may run the scenario itself until it passes.
   With `--tdd`, also name `workflow:unit-tdd`, and tell it that when the judge blocks an edit and it can't see how to comply, it stops and gates `fail` with `return-to: tdd` and the block reason verbatim.
   With `--inline`, don't spawn it: load the same skills yourself and do the step as they describe, writing `implementation.md` and its GATE, then go on at 6.2.
2. If it stops with `return-to: scenario`, the scenario looks wrong or needs a change a person must make, so show its reason and let the user decide.
   If it stops with `return-to: architecture`, the scenario needs a data-model or structural decision, so suggest `/workflow:arch` and come back to the cycle afterwards.
   If it stops with `return-to: tdd`, show the user the block reason and ask what to do.
   If they say to allow the edit, make it yourself in this session, where only the implementer's edits are judged, and then send the implementer on with SendMessage.
3. Spawn `workflow:test-runner` to run the scenario plus the scoped unit tests and linters for the changed files, and to write `test-lint.md`.
   If something fails, send the failures to the same implementer with SendMessage, so it keeps what it learned, and check again.
   If it isn't converging after a few rounds, stop and show the user where it's stuck.
4. Run the protected-path check from the git-safety reference.
   If it prints anything, commit nothing, show the user the diff and the new files, and stop.
5. Commit the code, its tests, the drivers and stubs, this scenario's test case and the user's domain-language stubs, and nothing under `.workflow/`.
   Stage new files, then commit with `git commit -- <paths>`, so the test cases of later scenarios stay staged for their own cycles.
   The message says why, in terms of what the scenario does for the user.
6. Tick the scenario in `spec.md` and go to section 7.

## 7. Refactor
1. In `propose` mode, read `git show HEAD` and the newest entry in `implementation.md`, and propose the clean-up in your reply, with why each item is worth it, or say nothing is worth cleaning up.
   The user approves it, changes it, skips it, or lets the implementer choose.
   If they skip it, go to section 8.
2. Spawn `workflow:implementer` for a refactor step, naming the same skills as in 6.1 and with the same `--tdd` and `--inline` handling, with the agreed plan or, in `auto` mode, telling it to choose, plus the protected paths and every scenario of the change.
   If it changes nothing, go to section 8.
3. Check every scenario of the change with the test-runner as in 6.3, sending failures back to the implementer.
4. Run the protected-path check as in 6.4, then commit the clean-up on its own, with a message that says why.

## 8. Next
If more scenarios were picked in 1.2, start the next cycle at section 5.
Otherwise report what was built and committed, and name the next step: `/workflow:atdd-cycle` to brainstorm the next scenario, or `/workflow:atdd-cycle finish` once every scenario of the change is in.
If the scenarios so far show the data model needs thinking through, mention `/workflow:arch`.
With `--tdd`, run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge off` once this invocation's cycles are done, and also when you stop early, so later work in the session isn't judged.

## 9. Finish
1. Every scenario in `spec.md` should be checked and have a test id; if some aren't, list them and ask whether to finish anyway.
2. Set `stages.build` to `done`, run section 4's steps 1–3, and note `git -C <workdir> rev-parse HEAD`.
3. Call the Workflow tool with `name: "workflow:workflow-autonomous-loop"` and these `args`:
   ```json
   {
     "title": "<feature + change title>", "scope": "<change title>",
     "featureDir": "<abs .workflow/<feature>/>", "phaseDir": "<abs change folder>",
     "workdir": "<abs repo root>", "baseRef": "main", "appDir": "<dir or .>",
     "testCmd": "<detected>", "isPeel": <bool>,
     "pendingStages": ["<those of test-lint, review, pr that aren't done or na>"],
     "flow": "atdd-cycle",
     "allScenarios": ["<every test id in spec.md>"],
     "protectedPaths": ["<pathspecs>"],
     "models": { "run": {...}, "review": {...}, "pr": {...}, "code": {...} }
   }
   ```
   Once it returns a task ID, set those stages to `in_progress`, tell the user it's running, and end your turn.
4. When it finishes, mark each stage `done` only if its output file has a GATE with `status: pass`, otherwise `failed`, and report the PR link and any open findings.
   On an escalation, set its `returnTo` stage back to `pending` and say what's needed; `test-lint` means the tests couldn't run, which is an environment problem.
5. Run the protected-path check against the noted sha (git-safety reference), which also catches what the review committed.
   If it prints anything, the review's fixes touched a test case, so tell the user before anything else, with the diff.
