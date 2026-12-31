---
description: Author a one-shot change's spec.md — the why and testable acceptance criteria.
argument-hint: [change slug] — blank to use the next change needing a spec
---

# /workflow:propose

Apply the `workflow:specification` skill, which owns the method and output formats.
This command only resolves the change and routes to what's next.
Also read `workflow:workflow-conventions` and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`.

## 1. Resolve the change
Find the active workflow under `.workflow/` from `state.json`.
Use the change in `$ARGUMENTS`, else the lowest-`order` change whose `stages.propose` is `pending` (respect `depends_on`).
If its `flow` is `atdd-cycle`, point the user to `/workflow:atdd-cycle`, which brainstorms its scenarios, and stop.
If its `stages.propose` is already `"done"`, stop and tell the user any change to the spec now happens outside the workflow.

For an `epic`, read `architecture.md` for this change's scope; for a `single`, the feature description is the scope.

## 2. Run the skill's method
Follow the specification skill for this change's scope: orient and seed `references.md`, then talk through and write `spec.md`.

## 3. Finalize
Set this change's `stages.propose = "done"`.
Route to the first of `architecture`, `design` and `build` whose status is `pending` for this change, set `currentStage` to it, and tell the user its command (`/workflow:arch`, `/workflow:design` or `/workflow:build`), along with the ones after it that are still pending.
