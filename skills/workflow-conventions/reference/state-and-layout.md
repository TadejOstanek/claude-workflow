# State & layout (workflow-conventions reference)

Read this when your stage creates, reads, or updates `.workflow/<feature-slug>/state.json`, or needs the
`.workflow/` folder layout or how to resume cold. Core GATE/checkbox conventions live in
`workflow:workflow-conventions` itself.

## Unit of work: the change

The unit is a **change** = one PR. Every change's spec is authored by `/workflow:propose` — orient in the code,
then talk through Why + Acceptance Criteria in one session, into `spec.md` — then, by default, `/workflow:arch` (the data-model &
structural-fit pass; skippable) — then `/workflow:design` (code design) and `/workflow:build` (the autonomous loop:
implement → test/lint → review → draft PR). When the work is too big for one PR, an **epic** groups several
changes: `/workflow:arch` plans the breakdown — the epic has **no spec of its own**, its intent lives in the
architecture doc — then each change runs the same propose → design → build.

`/workflow:start` picks the **mode**: `single` (one change, no epic architecture) or `epic` (architecture
breakdown + multiple changes).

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

- `<feature-slug>`/`<change-slug>`: short kebab-case. `.workflow/` stage filenames are fixed and **never** contain
  the feature/change name (the folder carries it).
- The **PR** stage writes no file — its draft-PR link is surfaced by `/workflow:build`.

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

- `mode`: `single` or `epic`. In `single` mode `epic.architecture` is `na` and `changes` has exactly one entry; in
  `epic` mode `epic.architecture` runs first (`/workflow:arch`) and populates `changes[]`.
- Stage status values: `pending` · `in_progress` · `done` · `failed` · `na`. An `na` stage is one that will
  **never** run for this change — it is neither `pending` nor blocking: resume never picks it, and "all stages
  done" treats `na` as satisfied.
- `spec` is what the change is specified by, and is set when the change is first scoped.
  `doc` means `spec.md` holds the acceptance criteria.
  Use it for work with no behaviour a user can observe, such as a refactor or plumbing, and for repos without acceptance tests.
  `acceptance` means the repo's human-written acceptance tests are the spec, and `spec.md` only lists the scenarios that make up this change (see the `workflow:specification` skill).
  Use it for a change with behaviour a user can observe, in a repo that has an acceptance-test suite.
  An epic can mix both kinds.
  A missing `spec` means `doc`.
- `propose` defaults to `"pending"` for every change.
- `design` defaults to `"pending"` for a `doc` change and to `"na"` for an `acceptance` change, because an acceptance change discovers most of its design while it iterates.
  Set it back to `pending` to run `/workflow:design` for an acceptance change anyway.
- `refactor` (acceptance changes only) is `propose` or `auto`, and a missing value means `propose`.
  With `propose`, `/workflow:build` proposes each refactor and waits for the user's approval, and with `auto` it refactors without asking.
  `/workflow:build auto` overrides it for one run.
- For an acceptance change, `build` stays `in_progress` while `/workflow:build` runs one red → green → refactor cycle per scenario, committing each green and each refactor.
  `spec.md`'s checked Scenarios record which ones are built.
  `/workflow:build finish` sets `build` to `done` and runs `test-lint`, `review` and `pr` over the whole change, so the draft PR opens only when the user asks.
- `architecture` is the per-change data-model & structural-fit stage (`/workflow:arch` in single mode), run **after `propose` and before `design`**.
  Default status when a change is first scoped: **single mode** → `"pending"`, **epic mode** → `"na"` (the epic's own architecture covers the data model; a change can opt back in by setting it to `pending` and running `/workflow:arch <change>`).
- `models` is the change's editable model+effort per role — `{role: {model, effort?}}`, copied
  from `config/default-models.json` (all roles; the example above is truncated) when the change is first scoped.
  Hand-edit freely. See `reference/models.md`.
- `ticket`, `branch` live **on each change** (not top-level — a workflow can have several changes, each with its
  own branch/PR). `null` until `/workflow:build` provisions them; see `reference/git-safety.md`.
- Per-change stages run: `propose` → `architecture` → `design` → `build` (the implementer writes the code and its tests) → `test-lint` → `review` → `pr`.
  The last four all run inside `/workflow:build`.
- **Once a stage is `done`, its own command won't re-run it** — `/workflow:propose`, `/workflow:arch`, and
  `/workflow:design` each stop if asked to redo an already-`done` stage. An earlier doc can still change after
  that, but only in place, by whichever later stage is actively running (e.g. `/workflow:design` editing an
  already-`done` `architecture.md`), and only after confirming with the user first. This never touches other
  stages' status in `state.json`.
- `/workflow:build` has two modes. **Resume** (`full`/blank) runs all stages minus those already `done` — the
  normal case. **Manual control** (`light` / `only <stages>` / `skip <stages>`) runs exactly the named subset
  *without* subtracting `done` — for ad hoc runs like forcing a lone re-run of `test-lint`. The change is committed by `review` if it
  runs, else by `pr`; pick neither and the loop leaves it uncommitted. Once `review` has cleanly committed a change
  it's treated as landed — this workflow doesn't re-land already-committed code; redo it outside this workflow.
  Unselected stages keep their prior status (run them in a later build, or mark `na` if never wanted).
- A stage is marked `done` only when its output file exists and its GATE is `pass` (where it has one).


## Resume

`state.json` is the sole cross-session recovery path. On entering any stage: read `state.json`, the epic
`architecture.md` and the change's own `architecture.md` if present, `spec.md`, `references.md` if present, and the
change's prior `.workflow/` files. If this stage's own file already exists, also read the *next* stages' files to
learn why it was sent back, then fix accordingly.
