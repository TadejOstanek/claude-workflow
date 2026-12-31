---
name: architectural-design
description: Methodology for the workflow's Architectural Design stage — decide how a change (or epic) fits the existing codebase and its data model, and (for an epic) how it breaks into changes (PRs). Use when running /workflow:arch or /workflow:epic.
---

# Architectural design stage

Goal: agree how the work fits the existing codebase, its structure and above all its data model, before code-level design (function and class names belong to `/workflow:design`).
There are two shapes:
- Single change (`/workflow:arch`): the data model and structural fit for one change, with no change breakdown.
  In a one-shot change it runs after `/workflow:propose` and before `/workflow:design`; in an ATDD change, when a scenario calls for it, using what the built scenarios showed.
  Its input is the change's `spec.md`.
- Epic (`/workflow:epic`): run first, with the same method, plus it captures the epic intent and breaks the work into changes (one PR each).
  Its input is the workflow `title`/description, since there is no epic spec file.

## Method
- Read `references.md` and `spec.md`, the code, and any architecture or practice docs in the repo; `orchestration:investigate` helps with codebase understanding.
  Append newly found files and symbols to `references.md`, tagged `(architecture)`, without rewriting or pruning another stage's lines.
- Understand the business processes currently modelled and the delta this work introduces.
- Scrutinise the data model: store or compute a field, extend an existing model or add a new one.
  Cover all stored state: DB, cache, in-memory, browser.
  "No data-model change" is a valid conclusion, but reach it explicitly.
- Respect existing architecture and conventions, and where target conventions exist, prefer them over deprecated patterns.
- Challenge the user's assumptions.
  For each fit decision, big or small, recommend an option with a reason, then get the user's call.
- Pressure-test the chosen design against the real code when complexity warrants.

## Change breakdown (epic only)
See `${CLAUDE_PLUGIN_ROOT}/skills/architectural-design/reference/epic-planning.md`.

## ADRs
If a decision is heavy enough to outlive this conversation, write the ADR now, while the reasoning is fresh (ask the user where ADRs live if the repo has no convention).
Most changes and epics need none.
It's the only permanent doc this workflow writes on its own.

## Output: `architecture.md`
Write to `.workflow/<feature>/architecture.md` for an epic or `.workflow/<feature>/<NN>-<slug>/architecture.md` for a single change.
Include:
- Data-model modifications for every kind of stored state, or an explicit "none".
- How the work fits, and all parts to modify (flows, views/controllers, templates, modules).
- Hard decisions taken and why.
- Architectural patterns the code design and implementation must follow.
- The ADR path, if one was written.
- For an epic, the extra content listed in `epic-planning.md`.

Use concise prose and plain bullets, no checkboxes, and end with the standard `## GATE`.

## Done when
The user agrees the approach.
A single change then goes to `/workflow:design`; for an epic see "Next steps" in `epic-planning.md`.
