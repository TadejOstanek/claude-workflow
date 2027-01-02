---
description: Start a one-shot change, specified and designed up front and then built in one go by the background loop, or (no argument) show where your one-shot changes are and what's next.
argument-hint: [what you want to build] [--tdd] — blank to show status
---

# /workflow:one-shot

A one-shot change runs `/workflow:propose` (the spec), `/workflow:arch` (data model and fit, skippable), `/workflow:design` (code design) and `/workflow:build` (implement, test, review, draft PR).
It suits work with no behaviour a user can observe, such as a refactor or plumbing, and repos without acceptance tests.
Behaviour a user can observe, in a repo with acceptance tests, belongs in `/workflow:atdd-cycle` instead, and work that spans several PRs starts with `/workflow:epic`.

Read the `workflow:workflow-conventions` skill and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`.

## No argument: status
Find every `.workflow/*/state.json` in the repo.
For each one-shot change in progress, report the feature, the change, its `currentStage` and the exact next command (`architecture` maps to `/workflow:arch`).
Mention other workflows in one line each, with their own command (`/workflow:atdd-cycle` or `/workflow:epic`).
If there are none, say that `/workflow:one-shot <what you want to build>` begins one.

## Argument given: scaffold a one-shot change
Only scaffold; don't design anything.
1. Derive a short kebab-case `<feature-slug>` from the description, and get the date with `date +%Y-%m-%d`.
2. If the work clearly spans several PRs, suggest `/workflow:epic` instead.
   If it's behaviour a user can observe and the repo has an acceptance-test suite (look through the available skills for one about acceptance tests, and for an acceptance-test directory), suggest `/workflow:atdd-cycle`.
   Go on if the user still wants a one-shot change.
3. Create `.workflow/<feature-slug>/` and write `state.json` per the schema: `mode:"single"`, `currentStage:"propose"`, and one change `slug:"01-<feature-slug>"` with `flow:"one-shot"`, every stage `pending`, and `models` copied from `${CLAUDE_PLUGIN_ROOT}/config/default-models.json`.
   With `--tdd`, set the change's `tdd` to `true`, so `/workflow:build` builds it with the hook-enforced unit-test TDD loop.
   If the user already knows the change touches no data model, offer to pre-skip `architecture` (`"na"`).
   If they know it's trivial enough to need no spec, offer to pre-skip `propose` (`"na"`, `currentStage:"design"`), as an override rather than a recommendation.
4. Tell the user the next command: `/workflow:propose`, or `/workflow:design` if `propose` was pre-skipped.
