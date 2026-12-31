# State & layout (workflow-conventions reference)

Read this when your stage reads or updates `.workflow/<feature-slug>/state.json`, or needs the folder layout or how to resume.

## Unit of work: the change

The unit is a change, which is one PR.
Each change runs `/workflow:propose` (the spec), then by default `/workflow:arch` (data model and structural fit), then `/workflow:design` (code design), then `/workflow:build`.
An acceptance change skips code design by default and is built with `/workflow:atdd-cycle` before `/workflow:build` ships it.
When the work is too big for one PR, an epic groups several changes: `/workflow:arch` plans the breakdown, the epic's intent lives in its architecture doc rather than a spec, and each change then runs the same stages.
`/workflow:start` picks the mode, `single` or `epic`.

## Folder layout

```
.workflow/<feature-slug>/
  state.json          # machine state — source of truth for resume + status (schema below)
  architecture.md     # EPIC ONLY: intent + how the work splits into changes (absent in single mode)
  <NN>-<change-slug>/ # one folder per change (single mode = exactly one; zero-padded order) — execution state
    references.md     # minimal append-only pointer list (path/symbol + one-line why + stage tag); seeded by
                      #   `propose`, appended to by every later stage as it discovers more relevant code — never
                      #   rewritten or pruned
    spec.md           # output of `propose`, read by every later stage; its shape depends on the change's `spec`:
                      #   `doc` = Why + checkbox Acceptance Criteria (the spec of record);
                      #   `acceptance` = Why + checkbox Scenarios pointing at the human-written acceptance tests,
                      #   which are the spec of record
    architecture.md   # data model & structural fit — output of the `architecture` stage (/workflow:arch); present
                      #   when that stage ran (single-mode changes by default); may note an ADR path
    code-design.md    # interactive; may note an ADR path if one was written
    design-critique.md # adversarial design-critic findings — present when that pass ran
    implementation.md # implementer's discoveries/deviations, for the code and its tests
    test-lint.md      # test & lint run report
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
      "slug": "01-data-model", "type": "feature", "spec": "doc", "order": 1, "depends_on": [],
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
  In `epic` mode `/workflow:arch` runs `epic.architecture` first and fills `changes[]`.
- Stage statuses are `pending`, `in_progress`, `done`, `failed` and `na`.
  An `na` stage never runs for this change: resume skips it and it counts as satisfied.
- `spec` is what the change is specified by, set when the change is first scoped.
  `doc` means `spec.md` holds the acceptance criteria.
  Use it for work with no behaviour a user can observe, such as a refactor or plumbing, and for repos without acceptance tests.
  `acceptance` means the repo's human-written acceptance tests are the spec, and `spec.md` only lists the scenarios that make up this change (see the `workflow:specification` skill).
  Use it for a change with behaviour a user can observe, in a repo that has an acceptance-test suite.
  An epic can mix both kinds, and a missing `spec` means `doc`.
- `propose` defaults to `pending`.
- `architecture` defaults to `pending` in single mode and `na` in epic mode, where the epic's architecture covers the data model.
  Set it to `pending` and run `/workflow:arch <change>` to opt a change back in.
- `design` defaults to `pending` for a `doc` change and to `na` for an `acceptance` change, which discovers most of its design while it iterates.
  Set it back to `pending` to run `/workflow:design` for an acceptance change anyway.
- `refactor` (acceptance changes only) is `propose` or `auto`, and a missing value means `propose`.
  With `propose`, `/workflow:atdd-cycle` proposes each refactor and waits for the user's approval, and with `auto` it refactors without asking.
- For an acceptance change, `build` stays `in_progress` while `/workflow:atdd-cycle` runs one red → green → refactor cycle per scenario, committing each green and each refactor.
  `spec.md`'s checked Scenarios record which ones are built.
  `/workflow:build` then sets `build` to `done` and runs `test-lint`, `review` and `pr` over the whole change, so the draft PR opens only when the user asks.
- `models` is the change's model and effort per role, `{role: {model, effort?}}`, copied from `config/default-models.json` when the change is first scoped and free to edit (see `reference/models.md`).
- `ticket` and `branch` live on each change, because each change has its own PR.
  They stay `null` until `/workflow:build` provisions them (see `reference/git-safety.md`).
- The stages run `propose` → `architecture` → `design` → `build` → `test-lint` → `review` → `pr`, and the last four run inside `/workflow:build`, except an acceptance change's `build`, which `/workflow:atdd-cycle` runs.
- A stage is `done` only when its output file exists and its GATE is `pass`.
- Once a stage is `done`, its own command won't run it again, except `/workflow:propose` for an acceptance change, which adds scenarios.
  A later stage may still edit an earlier doc in place, after confirming with the user, without changing that stage's status.

## Resume

`state.json` is how a new session picks up.
On entering a stage, read `state.json`, the architecture docs, `spec.md`, `references.md` and the change's earlier `.workflow/` files.
If this stage's own file already exists, read the later stages' files too, to learn why it was sent back.
