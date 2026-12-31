---
description: Start a new workflow — a single change or a multi-change epic — or (no argument) show status and the next step to resume.
argument-hint: [what you want to build] — blank to show status / resume
---

# /workflow:start

Read the `workflow:workflow-conventions` skill and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md` (layout, `state.json` schema).

Input: `$ARGUMENTS`

## No argument: status and resume
Find every `.workflow/*/state.json` in the repo.
For each active workflow report its title, `mode`, `currentStage`, the change if mid-pipeline, and the exact next command (`currentStage:"architecture"` maps to `/workflow:arch`, and `build` maps to `/workflow:atdd-cycle` for an acceptance change whose scenarios aren't all checked).
If there are none, say so and explain that `/workflow:start <what you want to build>` begins one.

## Argument given: scaffold a new workflow
Only scaffold; don't design anything.
1. Derive a short kebab-case `<feature-slug>` from the description, and get the date with `date +%Y-%m-%d`.
2. Pick the mode: `single` for one self-contained change (one PR), `epic` if it clearly spans several PRs or areas.
   If it's not obvious, ask the user.
3. In single mode, pick the spec kind (`spec` in the state reference).
   Check whether the repo has an acceptance-test suite: look through the available skills for one about acceptance tests, and for an acceptance-test directory.
   If it has one and the change has behaviour a user can observe, propose `acceptance`, otherwise propose `doc`, and let the user confirm.
   In epic mode `/workflow:arch` picks it per change.
4. In single mode, copy `${CLAUDE_PLUGIN_ROOT}/config/default-models.json` into the change as `models` (see `reference/models.md` in the conventions skill).
   In epic mode `/workflow:arch` seeds each change.
5. Create `.workflow/<feature-slug>/` and write `state.json` per the conventions schema.
   - single: `currentStage:"propose"` and one change entry `slug:"01-<feature-slug>"` with `spec` from step 3 and `models` from step 4.
     All stages are `pending` except `design`, which is `na` for an `acceptance` change.
     If the user already knows the change touches no data model, offer to pre-skip `architecture` (`architecture:"na"`).
     If the user already knows the change is trivial enough to need no spec, offer to pre-skip `propose` (`propose:"na"`, `currentStage:"design"`); this is a manual override, not something you recommend.
   - epic: `mode:"epic"`, `epic:{architecture:"pending"}`, `currentStage:"architecture"`, `changes:[]`.
6. Tell the user the next command: `/workflow:propose` for single (or `/workflow:design` if `propose` was pre-skipped), `/workflow:arch` for epic.
