# Models (reference)

Read this when your command launches `workflows/autonomous-loop.js`, spawns workflow agents itself (`/workflow:atdd-cycle`), or spawns `design-critic` from `/workflow:design`.

Each subagent role (`code`, `run`, `review`, `pr`, `design-critic`) has a model and an optional effort (`low|medium|high|xhigh|max`), where no effort means the session default.

- The defaults live in `${CLAUDE_PLUGIN_ROOT}/config/default-models.json`, shaped `role → { model, effort? }`.
- When a change is first scoped (`/workflow:one-shot`, `/workflow:atdd-cycle`, or `/workflow:epic` per change), the defaults are copied into its `state.json` as `models`.
  The change runs on that copy, so edit it by hand to override a role, for example `review` to `sonnet` with `xhigh` when there's no Opus access.
- `design-critic` has no default and inherits the session's model unless the change's `models` has an entry for it.

## Who reads what

The Workflow scripts have no filesystem access, so commands pass the roles a script needs as `args.models`, and scripts read them with `opt(role)`.
A command that spawns an agent with the Agent tool passes the role's model and effort itself.

- `/workflow:build` and `/workflow:atdd-cycle finish` read `code`, `run`, `review` and `pr` from `change.models`.
- `/workflow:atdd-cycle` uses `run` for the test-runner and `code` for the implementer during the cycles.
- `/workflow:design` reads `change.models["design-critic"]` if present.
- `/workflow:review-pr` has no roles: its agents inherit the session's model, or all take `--model <name>`.
- The `hooks/tdd-judge` hook reads `judge` from `config/default-models.json` itself, unless the repo's `workflow-tdd.json` sets `model`, because a hook sees no `state.json`.

A new role needs an `opt('<role>')` call where it's used and an entry in `config/default-models.json`.
