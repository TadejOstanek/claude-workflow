---
description: Author a change's spec.md — why + testable acceptance criteria, or for an acceptance change, brainstorm the scenarios people then write as acceptance tests.
argument-hint: [change slug] — blank to use the next change needing a spec
---

# /workflow:propose

Apply the `workflow:specification` skill, which owns the method and output formats.
This command only resolves the change and routes to what's next.
Also read `workflow:workflow-conventions` and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`.

## 1. Resolve the change
Find the active workflow under `.workflow/` from `state.json`.
Use the change in `$ARGUMENTS`, else the lowest-`order` change whose `stages.propose` is `pending` (respect `depends_on`).
If its `stages.propose` is already `"done"`, it depends on its `spec`:
- For a `doc` change, stop and tell the user any change to the spec now happens outside the workflow.
- For an `acceptance` change, continue: running it again plans and adds more scenarios to the same change.
  Don't remove or uncheck a checked scenario unless the user asks.

For an `epic`, read `architecture.md` for this change's scope; for a `single`, the feature description is the scope.

## 2. Run the skill's method
Follow the specification skill for this change's scope: orient and seed `references.md`, then talk through and write `spec.md`.

## 3. Finalize
Set this change's `stages.propose = "done"`.
Route to the first of `architecture`, `design` and `build` whose status is `pending` for this change, set `currentStage` to it, and tell the user its command (`/workflow:arch`, `/workflow:design`, or for `build` `/workflow:atdd-cycle` on an acceptance change and `/workflow:build` otherwise), along with the ones after it that are still pending.
For an `acceptance` change that's being built already, the next step is `/workflow:atdd-cycle` for the new scenarios.
