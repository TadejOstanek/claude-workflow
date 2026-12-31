---
description: Run the architectural design pass for one change: scrutinize its data model and how it fits the codebase. A one-shot stage between propose and design, and optional in an ATDD cycle when a scenario calls for it. Writes architecture.md.
argument-hint: [change slug] — blank uses the sole change in single mode
---

# /workflow:arch

Apply the `workflow:architectural-design` skill, single-change shape.
Read `workflow:workflow-conventions` and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`.
Epic planning is `/workflow:epic`.

1. Resolve the change from `$ARGUMENTS` (blank means the sole change in single mode; required in an epic).
   If its `stages.architecture` is already `"done"`, stop: later corrections happen in place during a later stage, after confirming with the user.
   Its `stages.propose` must be `"done"`; if not, point the user to `/workflow:propose` for a one-shot change or `/workflow:atdd-cycle` for an ATDD one, and stop.
   Read its `spec.md`, and for an `atdd-cycle` change also the scenarios built so far and the newest `implementation.md` entries.
2. If the change plainly has no data-model or structural dimension (a copy tweak, a config flip), say so and offer to skip it with `stages.architecture="na"`.
3. Otherwise run the stage interactively per the skill.
   "No data-model change" is a valid outcome if reached explicitly.
4. Write `.workflow/<feature>/<NN>-<slug>/architecture.md` per the skill, ending with a `## GATE`, and set `stages.architecture="done"`.
5. Name the next command: `/workflow:design` for a one-shot change whose design is pending, else `/workflow:build`; `/workflow:atdd-cycle` for an ATDD change.
   For a one-shot change, set `currentStage` to match.
