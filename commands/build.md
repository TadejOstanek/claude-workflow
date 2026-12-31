---
description: Run the autonomous loop for a change — creates the branch, then implement (code + tests) always, then optional test/lint, review, draft PR. Launches a background Workflow; reports when it finishes.
argument-hint: [change slug] [full | light | only <stages> | skip <stages>] — stages: test-lint review pr. Acceptance change: [test ids | all] [auto] | refactor | finish
---

# /workflow:build

This command **authorizes** running the Workflow tool. Read `workflow:workflow-conventions` for the GATE format,
plus its reference files:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md` — checkout safety + branch provisioning
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md` — the per-role model+effort defaults and per-change `models`

If the resolved change's `spec` is `acceptance`, skip sections 1–3 and follow "An acceptance change" at the end instead.

## 1. Resolve the change + compute what's left (you have filesystem access — the loop does not)
1. Find the active workflow under `.workflow/` from `state.json`. Pick the change from `$ARGUMENTS`, else the
   lowest-`order` change whose `stages.design` is `done` and whose later stages aren't all `done` (respect
   `depends_on`; an `na` stage counts as satisfied here).
   `stages.design` and `stages.propose` must both be `done` — if not, stop and point the user to `/workflow:propose`
   then `/workflow:design`. Note this change's `ticket`/`branch` (live on the change entry — see the
   state-and-layout reference above). The loop's agents always read `spec.md` directly from the phase dir — no
   path resolution needed here. (`$ARGUMENTS` may also carry a stage selection — see step 2.)
   **Resolving the change when blank:** in `single` mode default to the sole change **even when it's fully built**
   (manual control on an already-built change), so `/workflow:build only build` resolves with no change name. In
   `epic` mode a fully-built change won't be auto-picked (no pending later stages) — name it to rebuild.
2. **Choose which stages to run.** The stages, in order, are `build` (the implementer, writing the code and its tests), then `test-lint`, `review`, `pr`.
   The PR stage authors its own manual-QA section, and there is no separate QA stage. Two modes, picked from `$ARGUMENTS`:
   - **Resume** (`full` or blank) — the normal case. Selected = all stages, then **subtract any already `done`** (a
     stage is done if `state.json` says `done` **or** its output file has a `## GATE` of `status: pass`; `pr` is
     done if a draft PR exists via `gh pr view`).
   - **Manual control** (`light` / `only <stages>` / `skip <stages>`) — an ad hoc run of an explicit subset, e.g.
     forcing a lone re-run of `test-lint`. Run **exactly** the selection, **without** subtracting `done`. `light` =
     just `build`; `only <stages>` = exactly those; `skip <stages>` = every stage except those. This mode trusts
     your selection — it runs what you name even if an upstream stage isn't built.

   Build `pendingStages` from the mode above and pass it to the loop; unselected stages are omitted (the loop skips
   them).
   - **Landing the code — who commits:** `review` commits when it runs; with `review` skipped, `pr` commits (and
     opens/updates the draft PR, **rewriting its body**). Select **neither** `review` nor `pr` (e.g. plain `light`)
     and the loop leaves your changes uncommitted for you to handle. Once `review` has passed, treat the change as
     one-way: redo work outside this workflow rather than re-landing code through it.
3. Detect the test runner per the test-runner-detection reference above — this
   must resolve to a concrete `testCmd` string (e.g. `pytest`, `npm test`, or `peel test` as a runner placeholder
   for peel — see the heuristic), never a bare flag; additionally set `isPeel:true` when the runner is peel. If no
   runner can be detected, **ask the user** for a command instead
   of passing `testCmd: null` — a null `testCmd` silently skips the whole test-lint stage. The implementer generates any migrations itself (through peel when `isPeel`), so there is no migrate command to resolve.
   `baseRef` = `main`; `appDir` = the change's primary directory **to test/migrate** — the app/module dir the change lives in (e.g. `goods`);
   with peel the loop passes it as `--arg` to scope the tests, so use `.` only if the change truly spans apps.
4. Determine `workdir` — the **absolute** repo root path (there is no worktree). **Provision or verify this
   change's branch** (the git-safety reference above) before launching — the background loop can't pause to ask:
   - **`branch` already set** on this change (a rebuild, or a redo after review sent it back) — run **checkout
     safety**: the tree must be clean and currently on that `branch`. If not, **stop and ask the user** to check
     out the right branch (committing/stashing foreign work) instead of launching.
   - **`branch` not set** (the normal first-build case) — run checkout safety for being on `main`: the tree must
     be clean and currently on `main`. If not, **stop and ask the user** to resolve it — never switch over foreign
     work. Once safe, prompt for the **ticket number**, derive `{username}/sc-{ticket}/{description}` (username
     from `git config user.name` / `gh api user --jq .login`), create it with `git checkout -b <branch> main`, and
     record `ticket`, `branch` on this change in `state.json`.

   Once safe, the loop's git/test/PR commands run in `workdir`.
5. **Models:** take `code`/`run`/`review`/`pr` from `change.models` in `state.json` as `models` for step 2.

## 2. Launch the loop (async — then end your turn)
Call the **Workflow** tool with `name: "workflow:workflow-autonomous-loop"` and `args` (keep the arg keys exactly —
the loop reads them):
```json
{
  "title": "<feature + change title>", "scope": "<change title>",
  "featureDir": "<abs path to .workflow/<feature>/>",
  "phaseDir": "<abs path to the change folder .workflow/<feature>/<NN>-<change>/>",
  "workdir": "<abs repo root>",
  "baseRef": "main", "appDir": "<dir or .>",
  "testCmd": "<detected or null>", "isPeel": <bool>,
  "pendingStages": ["..."],
  "models": { "code": {"model": "...", "effort": "..."}, "run": {...}, "review": {...}, "pr": {...} }
}
```
**Only after the Workflow call returns a task ID** (a failed or interrupted launch must leave `state.json`
untouched), set `state.json` stage `build` (and the rest of this change's pipeline) to `in_progress` — then tell the user the loop
is running in the background (they can watch with `/workflows`) and **end your turn**. The loop returns later via
a task notification.

## 3. When the loop finishes (you'll be notified) — verify, don't trust
Read the loop's returned result, then **confirm against disk**: for each stage that ran, read its output file
(`implementation.md`, `test-lint.md`, `review.md`) and mark the stage `done` only if its
`## GATE` is `status: pass`; otherwise `failed`. The draft PR link comes from the loop result (no file). Update
`state.json` accordingly.
Report to the user: tests green / skipped, review committed?, draft PR url, open non-critical findings. If the
change was **committed** (by `review` or `pr`), say so and report the result. If **neither** ran (a pure
light build), the loop leaves the change uncommitted — report that and remind them to review and commit it
themselves.
- If the result has an **escalation** (`returnTo`), set that stage back to `pending`. If `returnTo` is `test-lint`,
  tests could not run at all — an environment/infra problem (missing/expired credentials, Docker down, image build
  failure), not a design issue. Just describe the concrete problem from `reason` and tell the user to fix their
  environment, then re-run `/workflow:build` to resume — do **not** point them at `/workflow:design` or
  `/workflow:arch` for this case. For any other `returnTo`, tell the user what decision is needed and point them to
  `/workflow:design` or `/workflow:arch`.
- If tests were **skipped** (runner unavailable), remind the user to run them before merging.
Do not edit code yourself — corrections always go back through the loop.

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
