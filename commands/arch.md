---
description: Run the Architectural Design stage — scrutinize the data model and how the work fits the codebase before code design. For an epic, also break it into changes (PRs). Writes architecture.md.
argument-hint: [change slug] — single mode: blank uses the sole change; epic mode: ignored
---

# /workflow:arch

Apply the `workflow:architectural-design` skill.
Read `workflow:workflow-conventions` for the GATE format, and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md` for the file layout and `state.json` schema.

Resolve the active workflow from `state.json`, then pick the shape:
- If `mode:"epic"` and `epic.architecture != "done"`, run epic planning: capture the epic intent and break the work into changes, as well as the data-model and fit method.
  It runs once, before any change.
- Otherwise run the per-change pass, for a single-mode change or a named epic change whose `stages.architecture` is `"pending"`.

## Per-change data-model and fit pass
Argument: `$ARGUMENTS`, a change slug (blank in single mode means the sole change; required in an epic).
1. Resolve the change.
   If its `stages.architecture` is already `"done"`, stop: this command doesn't re-open it, and later corrections happen in place during a later stage (for example `/workflow:design` editing `architecture.md` after confirming with the user).
   Its `stages.propose` must be `"done"`; if not, stop and tell the user to run `/workflow:propose` first.
   Read its `spec.md`.
2. If the change plainly has no data-model or structural dimension (a copy tweak, a config flip), say so and offer to skip: set `stages.architecture="na"` and `currentStage` as in step 5, and point the user at the command step 6 names.
3. Otherwise run the stage interactively per the skill (single shape), with no change breakdown.
   "No data-model change" is a valid outcome if reached explicitly.
4. Write `.workflow/<feature>/<NN>-<slug>/architecture.md` per the skill, ending with a `## GATE`.
5. In `state.json`, set this change's `stages.architecture="done"`.
   Set `currentStage="design"` if its `stages.design` is `pending`, else `currentStage="build"` (an `acceptance` change skips design by default).
6. Tell the user to run `/workflow:design` for this change, or, when design is skipped, `/workflow:atdd-cycle` for an acceptance change and `/workflow:build` otherwise.

## Epic planning
Follow `${CLAUDE_PLUGIN_ROOT}/skills/architectural-design/reference/epic-planning.md` for the change-breakdown approach and the full procedure.
Each resulting change is then specced individually via `/workflow:propose`.
