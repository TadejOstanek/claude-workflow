# State & layout (workflow-conventions reference)

Read this when your stage reads or updates `.workflow/<feature-slug>/state.json`, or needs the folder layout or how to resume.

## Unit of work: the change

The unit is a change, which is one PR, and its `flow` says which workflow drives it.
- A `one-shot` change, started by `/workflow:one-shot`, runs `/workflow:propose` (the spec), `/workflow:arch` (data model and fit, skippable), `/workflow:design` (code design) and `/workflow:build` (the background loop).
- An `atdd-cycle` change, started by `/workflow:atdd-cycle`, is built test-first: each run brainstorms a scenario or runs a red → green → refactor cycle on one, `/workflow:arch` is optional when a scenario calls for it, and `finish` runs the background loop's test-lint, review and PR.

When the work is too big for one PR, `/workflow:epic` plans it: the epic's intent and breakdown live in its `architecture.md`, and each of its changes then runs its own flow.

## Folder layout

```
.workflow/<feature-slug>/
  state.json          # machine state — source of truth for resume + status (schema below)
  architecture.md     # EPIC ONLY: intent + how the work splits into changes (absent in single mode)
  <NN>-<change-slug>/ # one folder per change (single mode = exactly one; zero-padded order) — execution state
    references.md     # minimal append-only pointer list (path/symbol + one-line why + stage tag); seeded by
                      #   `propose`, appended to by every later stage as it discovers more relevant code — never
                      #   rewritten or pruned
    spec.md           # read by every later stage; its shape depends on the change's `flow`:
                      #   `one-shot` = Why + checkbox Acceptance Criteria (the spec of record);
                      #   `atdd-cycle` = Why + checkbox Scenarios pointing at the human-written acceptance tests,
                      #   which are the spec of record
    architecture.md   # data model & structural fit — output of the `architecture` stage (/workflow:arch); present
                      #   when that stage ran ; may note an ADR path
    code-design.md    # interactive; may note an ADR path if one was written
    design-critique.md # adversarial design-critic findings — present when that pass ran
    implementation.md # implementer's discoveries/deviations, for the code and its tests
    test-lint.md      # final independent test & lint run report
    review.md         # review verdict + findings
```

Slugs are short kebab-case.
Stage filenames are fixed and don't contain the feature or change name, because the folder carries it.
The PR stage writes no file, and `/workflow:build` reports its link.

## state.json schema

```json
{
  "feature": "add-foo",
  "title": "Add Foo to Bar",
  "created": "2026-06-17",
  "mode": "single",
  "currentStage": "propose",
  "epic": { "architecture": "na" },
  "changes": [
    {
      "slug": "01-data-model", "type": "feature", "flow": "one-shot", "order": 1, "depends_on": [],
      "models": { "code": { "model": "sonnet" }, "review": { "model": "opus" } },
      "ticket": null, "branch": null,
      "stages": {
        "propose": "pending", "architecture": "pending", "design": "pending",
        "build": "pending", "test-lint": "pending", "review": "pending", "pr": "pending"
      }
    }
  ]
}
```

- `mode` is `single` or `epic`.
  In `single` mode `epic.architecture` is `na` and `changes` has one entry.
  In `epic` mode `/workflow:epic` runs `epic.architecture` first and fills `changes[]`.
- Stage statuses are `pending`, `in_progress`, `done`, `failed` and `na`.
  An `na` stage never runs for this change: resume skips it and it counts as satisfied.
- `flow` is `one-shot` or `atdd-cycle`, set when the change is first scoped, and an epic can mix both.
  In a `one-shot` change `spec.md` holds the acceptance criteria.
  In an `atdd-cycle` change the repo's human-written acceptance tests are the spec, and `spec.md` only lists the change's scenarios (see the `workflow:specification` skill).
- Stage defaults for a `one-shot` change: all `pending`, except `architecture`, which is `na` in an epic, where the epic's architecture covers the data model.
- Stage defaults for an `atdd-cycle` change: `architecture` and `design` `na`, the rest `pending`.
  `/workflow:arch <change>` runs the architecture pass on request, and design emerges while iterating.
- Set an `na` stage to `pending` to opt a change back in.
- `tdd` (`one-shot` only, optional, default `false`) builds the change with the hook-enforced unit-test TDD loop, set by `/workflow:one-shot --tdd` or `/workflow:build --tdd`.
  An `atdd-cycle` change takes `--tdd` per run instead.
- `refactor` (`atdd-cycle` only) is `propose` or `auto`.
  With `propose`, `/workflow:atdd-cycle` proposes each refactor and waits for the user's approval, and with `auto` it refactors without asking.
- In an `atdd-cycle` change, `propose` is `done` once `spec.md` has a Why and a scenario, and `build` stays `in_progress` while the cycles run, with `spec.md`'s checked Scenarios recording which are built.
  `/workflow:atdd-cycle finish` sets `build` to `done` and runs `test-lint`, `review` and `pr` over the whole change, so the draft PR opens only when the user asks.
- `models` is the change's model and effort per role, `{role: {model, effort?}}`, copied from `config/default-models.json` when the change is first scoped and free to edit (see `reference/models.md`).
- `ticket` and `branch` live on each change, because each change has its own PR.
  They stay `null` until `/workflow:build` or `/workflow:atdd-cycle` provisions them (see `reference/git-safety.md`).
- The stages are `propose` → `architecture` → `design` → `build` → `test-lint` → `review` → `pr`.
- A stage is `done` only when its output file exists and its GATE is `pass`.
- Once a stage is `done`, its own command won't run it again.
  A later stage may still edit an earlier doc in place, after confirming with the user, without changing that stage's status.

## Resume

`state.json` is how a new session picks up.
On entering a stage, read `state.json`, the architecture docs, `spec.md`, `references.md` and the change's earlier `.workflow/` files.
If this stage's own file already exists, read the later stages' files too, to learn why it was sent back.
