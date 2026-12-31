---
name: workflow-conventions
description: Shared handoff contract for the multi-agent dev workflow — GATE format and checkboxes-vs-prose every stage and agent needs. Read by every workflow command and agent. Points to reference/ files (state.json schema, folder layout, git safety, test-runner detection) for detail only the stages that need it should load.
---

# Workflow Conventions (shared handoff contract)

Stages share no conversation, so the files they read and write are the only handoff.
Keep the wording of produced `.md` files terse, but never drop a requirement, criterion or decision to get there, because every later stage depends on it.

## Checkboxes vs prose

Use checkboxes (`- [ ]`) only for steps to perform or conditions that must be true, such as acceptance criteria, scenarios, QA steps and planned test behaviours.
Everything else, including the GATE block, is prose.

## GATE section (end of every stage output file)

```
## GATE
- status: pass | fail
- summary: <one line>
- next: <next stage name | escalate>
```
On `fail`, also add `- return-to:`, `- reason:` and `- instructions:`.
Non-interactive stages also return the gate as structured output, and `/workflow:build` re-checks each on-disk GATE after the loop.

## Further detail (read only when your stage needs it)

- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/state-and-layout.md`: the unit of work, the `.workflow/` layout, the `state.json` schema and resume.
  Read by every command that touches `state.json`.
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/git-safety.md`: checkout safety, branch provisioning and protected paths, read by `build` and `atdd-cycle`.
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`: detecting a repo's test command, read by `build` and `review-pr`.
- `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/models.md`: per-role model and effort, read by `build`, `atdd-cycle` and `design`.
