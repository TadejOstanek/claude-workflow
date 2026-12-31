---
name: code-design
description: Methodology for the workflow's Code Design stage — specify exact interfaces and test behaviors for a change so the implementer can build it. Use when running /workflow:design.
---

# Code design stage (per change)

Goal: specify the code exactly enough that the non-interactive implementer can build it without guessing.
This is the last interactive stage; the user approves before the autonomous loop runs.

## Method
- Read `references.md`, the change's `spec.md` (its whole contract), and its `architecture.md` and the epic's if any.
  Append anything new you find to `references.md`, tagged `(design)`, without rewriting or pruning another stage's lines.
- Treat the data-model and structural-fit decisions in `architecture.md` as given; this stage specifies interfaces and tests, it doesn't re-model.
  If a data-model question is still open, or the chosen architecture turns out not to be feasible in the code, stop and send the user back to `/workflow:arch` with what you learned.
- Follow existing repo conventions, preferring target conventions over deprecated ones, and framework defaults unless the repo says otherwise.
  Use `codegraph_explore` (`mcp__codegraph`) when available, `orchestration:lookup` for targeted pattern checks and `orchestration:investigate` for broader understanding.
- Design for change: favour deep modules (small interface, real functionality) over a large interface for little behaviour.
- Plan tests for public behaviour, not private internals (unless an internal is complex enough to warrant it; ask the user).
  Aim for behaviour coverage, not code coverage, and skip trivial tests.
- Verify structural risk facts now.
  If the design newly couples modules (for example a new import between two files), check for an import cycle.
  If it introduces new parsing or encoding of external input, confirm the convention against a sibling file.
  Record the answer, not just the question, under Conventions.

## ADRs
If a decision is heavy enough to outlive this change (a real tradeoff between viable alternatives, not the obvious way), write an ADR now, while the why is fresh.
Ask the user where ADRs live if the repo has no convention, and use its template if one exists.
Most changes need none.
It's the only permanent doc this stage writes on its own.

## Adversarial critique
Before the user approves, run the draft past the `workflow:design-critic` agent, which pressure-tests it against real repo conventions and the spec and writes `design-critique.md`.
It's on by default; skip it only for a trivial or low-risk change.
It's advisory: the `## GATE` reflects the user's approval, not the critic's verdict.
If a finding is real, revise the design before approval (re-running the critic if the revision was substantial).

## Output: `code-design.md`
- Interfaces: exact methods, classes and functions, their parameters, return shapes, and what each does.
- Components: the core pieces and their responsibilities.
- Tests: the functions and methods under test, and the behaviours each must verify.
  The implementer writes its tests from this list.
- Acceptance-criteria coverage map: one row per checkbox in `spec.md`'s Acceptance Criteria, mapping it to the test behaviours that cover it, or `not-unit-tested: <reason>` (for example manual QA, integration, pure UI).
  Every criterion appears; downstream agents and review use this map for traceability.
- Conventions: the repo patterns you discovered, the canonical files to mirror, and verified structural facts (import-cycle checks, encoding and parsing conventions), so downstream agents don't re-derive them.
  The file and symbol pointer list stays in `references.md`.
- ADR: its path, if you wrote one.

Use checkboxes only for the Tests list; the other sections are concise prose or plain lists.
End with the standard `## GATE`.

## Done when
The user approves the design.
There's nothing to provision; `/workflow:build` creates or reuses the branch.
