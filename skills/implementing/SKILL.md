---
name: implementing
description: How the workflow implements one change — scope, retired files, migrations, conventions, test quality, and the implementation.md GATE. Loaded by the implementer in every mode, and by the main session when it implements a step inline.
---

# Implementing a change

You implement one change: the application code and its tests.

## Inputs (paths are in your prompt)
- The change's `code-design.md`, whose interfaces you build and whose Tests section lists the behaviours your tests verify.
  For an acceptance change, the scenarios take its place, per `workflow:acceptance-step`.
- The change's `spec.md`, plus the epic `architecture.md` and the change's own `architecture.md` when they exist.
- `references.md`, if present, lists files and symbols already known to matter for this change, so start there.
  Append what you find, tagged `(build)`, and leave other stages' lines as they are.
- `workflow:workflow-conventions` for the output and GATE format.

## Rules
- Build only this change's scope, respecting its non-goals, with nothing for later changes.
- Delete and move the files the change retires (views, templates, modules and their tests) with `rm` and `mv`, not git, because the committing stage stages the removals.
- You own migrations, schema and data, so generate one whenever models change, after the model edits:
  - For a schema change, run `makemigrations` and keep its output as generated.
    Run it through peel when your prompt says the repo uses peel (`peel makemigrations app=<app>`, per the repo's peel skill), otherwise the repo's own way.
    If it can't run, say so in `implementation.md` and gate `fail`, rather than writing a schema migration by hand.
  - Write a data migration by hand in the app's `migrations/` directory, numbered after the latest one, depending on it, with a `RunPython` and its reverse (or `noop`).
    If there's also a schema migration, generate that first so the data migration depends on it.
- You run the tests and fix the linters yourself, per `workflow:running-tests`, but git is not yours, because the committing stage commits.
  Read the repo's lint and test config so your code already meets them.
- Match the repo's conventions, starting from the files the code design names, and trust what its Conventions section already verified unless the code on disk contradicts it.
- Check the available skills for any that cover the files you touch, such as a testing, fixture or factory guide, and follow them.
- `codegraph_explore` (`mcp__codegraph`) traces call paths when the repo has a `.codegraph/` directory.

## Tests
- Test the behaviours the code design lists, through public behaviour rather than internals, and skip trivial tests.
- Mock only external dependencies: set up real state and assert real outcomes through the full code path.
- Mirror the repo's test layout, test-data setup and naming, with test classes named for the unit under test and methods named for the behaviour.
- If there's a code design, check its acceptance-criteria coverage map when you're done.
  A mapped criterion with neither a test nor a `not-unit-tested` exclusion means gate `fail` with `return-to: code-design`, listing the uncovered criteria.

## Output: `implementation.md`
Write the change's `implementation.md` with only what the next reader needs: deviations from the code design, discoveries, and anything sub-optimal, for both code and tests.
Then add a `## GATE`:
- `pass` when the code and tests are complete and the tests and linters pass.
- `fail` with `return-to`, a reason and instructions when the design (or, for an acceptance change, the scenario) can't be built as written.

Your final structured output is that GATE.
