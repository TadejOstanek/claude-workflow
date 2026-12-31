---
description: Plan work that spans several PRs: capture the epic's intent and architecture and break it into changes, each then run as a one-shot change or an ATDD cycle. Blank shows the epic's status.
argument-hint: [what you want to build] — blank to show status or refine the plan
---

# /workflow:epic

Apply the `workflow:architectural-design` skill, following `${CLAUDE_PLUGIN_ROOT}/skills/architectural-design/reference/epic-planning.md` for the breakdown and the procedure.
Read `workflow:workflow-conventions` and `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`.

## Argument given: plan a new epic
1. Derive a short kebab-case `<feature-slug>` from the description, and get the date with `date +%Y-%m-%d`.
2. Create `.workflow/<feature-slug>/` and write `state.json` with `mode:"epic"`, `epic:{architecture:"in_progress"}`, `currentStage:"architecture"` and `changes:[]`.
3. Run epic planning with the user, which writes `architecture.md` and fills `changes[]`.

## No argument: status or refine
Find the epics under `.workflow/`.
If one's `epic.architecture` isn't `done`, continue its planning.
Otherwise report each change with its flow, its current stage and its next command: `/workflow:propose <change>` and onwards for a `one-shot` change, `/workflow:atdd-cycle <change>` for an `atdd-cycle` change.
