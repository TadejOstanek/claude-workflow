---
description: Run the Code Design stage for a change — specify exact interfaces and test behaviors. Writes code-design.md. Last interactive stage before the autonomous loop.
argument-hint: [change slug] — blank to use the next change needing design
---

# /workflow:design

Apply the `workflow:code-design` skill.
Read `workflow:workflow-conventions` for the GATE format, plus its reference files:
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md` for the file layout and `state.json` schema
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md` for `design-critic`'s model

1. Resolve the active workflow from `state.json`.
   Use the change in `$ARGUMENTS`, else the lowest-`order` change whose `stages.design` is `pending` (respect `depends_on`).
   If its `stages.design` is already `"done"`, stop and tell the user any further design change happens outside the workflow.
   Its `stages.propose` must be `done` (`spec.md` exists); if not, stop and tell the user to run `/workflow:propose` first.
   Read the change's `spec.md`, its `architecture.md` and the epic `architecture.md` if present.
2. Check this change's `stages.architecture`:
   - `pending`: stop and tell the user to run `/workflow:arch` first, because that stage owns the data model.
   - `done`: use its `architecture.md` as the decided data model.
     If it turns out to be wrong mid-design, confirm the correction with the user and edit `architecture.md` in place; `/workflow:arch` won't re-run.
   - `na`: proceed, but if a data-model or structural question turns out to need deciding, stop and send the user to `/workflow:arch <change>` (its first pass, not a re-run).
3. Run the stage interactively per the skill, using `orchestration:lookup` or `orchestration:investigate` to discover conventions.
4. Write `.workflow/<feature>/<change>/code-design.md`, with checkboxes and a `## GATE`.
5. Ask the user whether to run the `workflow:design-critic` agent against the draft (default yes; skip only for a trivial or low-risk change).
   If `change.models["design-critic"]` exists, spawn it with that `model` override, otherwise with no override (it keeps `model: inherit`); effort isn't settable for this agent.
   Give it this change's `code-design.md`, `architecture.md` (if any) and `spec.md`; it writes `.workflow/<feature>/<change>/design-critique.md` and returns findings.
   Present the findings next to the design.
   The critique is advisory: if a finding reveals a real problem, revise `code-design.md` (re-running the critic if the revision was substantial), and proceeding without addressing a finding is the user's call.
6. Update `state.json`: this change's `stages.design="done"` and `currentStage="build"`.
