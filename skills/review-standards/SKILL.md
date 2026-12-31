---
name: review-standards
description: Shared review methodology for the workflow — severity vocabulary, judge priorities, false-positive discipline, and how to judge spec-satisfaction. Read by every reviewing agent (reviewer, spec-auditor, pr-reviewer) so each applies the same rubric instead of restating it.
---

# Review standards (shared rubric)

The vocabulary and priorities every reviewing agent shares, whether you review the workflow's own change (`reviewer`) or an external PR (`spec-auditor`, `pr-reviewer`).

## Judge, in priority order

1. No regressions or new bugs.
   Be adversarial about correctness, invariants, data integrity and migrations.
   A correctness finding outranks a convention nit.
2. The change satisfies its specification (see "Judging spec-satisfaction" below when it carries a spec).

## Severity

- `critical` blocks merge: a real bug, data-loss or corruption risk, broken migration, violated invariant, an unmet spec scenario, or a hard convention break the team would reject.
- `major` is a genuine problem worth fixing, but not merge-blocking on its own.
- `minor` is a small improvement.
- `nit` is optional trivia (naming, phrasing).

A review is clean when no `critical` findings remain.

## False-positive discipline

A wrong finding costs more than a missed nit.
Don't flag:

- Pre-existing issues: code the change didn't touch, or a problem already on the base branch.
  Review only lines the change modified or added, plus their direct consequences.
- Linter, type-checker or formatter territory, such as unused imports, spacing or obvious type mismatches.
- Intentional related changes, such as a refactor or rename the change deliberately makes.
- Style preferences a senior wouldn't block on.
- Speculation: if you can't tie it to a concrete failing input or state, it's a question, not a finding.

Every finding names a concrete failure: the input or state, and the wrong outcome.

## Judging spec-satisfaction

The form of "the spec" depends on the context you're reviewing in.

(a) Workflow-internal review (`reviewer`).
The change carries its own `spec.md` (`## Why` plus checkbox `## Acceptance Criteria`) and a `code-design.md`.
Its acceptance-criteria coverage map is the traceability contract: for each row, verify the listed test behaviors exist and actually cover that criterion.
Emit the map with `✓` (covered) or `✗` (gap).
Any `✗` is critical.

(b) Reviewing a PR with no `code-design.md` (`spec-auditor`, invoked from `workflow:review-pr`).
Assemble the spec from what's available: any doc or markdown file the PR changed, the PR description (title and body), and anything the user pasted from the story or ticket.
None of these need a particular format.
Extract the discrete, testable claims each source makes, then build the claim → code/test mapping yourself from that combined spec and the diff.
A claim with no corresponding code or test, or code that contradicts it, is `critical` (unmet spec).
If nothing spec-like exists anywhere, this dimension is N/A, not a finding.

## Judging conventions and architectural fit

Check whether the change fits how this repo is actually built.
Keep it concrete, since an open-ended "is this well-architected?" pass only produces subjective nits.
Check specifically:

- Layering: logic sits in the layer this repo uses for it (for example, business logic in a view when sibling files put it in the model layer).
  Name the sibling files you compared against.
- Naming and structure match the canonical files named in `code-design.md`'s Conventions section, or the nearest sibling files when there is no `code-design.md`.
- Dead or duplicated code the change introduced.
- A violated hard rule in a `CLAUDE.md` covering a touched directory.

Use the existing severities: a real layering violation or hard-rule break is `critical` or `major`; a style preference is `minor` or `nit`, or dropped per the false-positive discipline.

## Judging against repo guides

A repo may carry its own review guides, such as skills, ADRs and `CLAUDE.md` files.
When one is handed to you for a dimension, its rules are the standard for that dimension.
Cite the guide path and the rule in the finding's `rule`, and quote or name the rule's heading so a verifier can check it.
A rule the guide doesn't state isn't a rule: opinions that go beyond the guide are dropped for a guide-only dimension.
Guides are read as they are on the PR branch, so a rule the PR adds applies to the PR itself.
Severity follows the guide's own wording, so a "must" or "never" is `critical` or `major` and a "prefer" is `minor`.

## Follow-up suggestions (non-blocking)

These are separate from findings and never carry a severity or affect the verdict or a commit.
While judging fit you may notice pre-existing code near the change that would benefit from a refactor.
Rather than raising it as a finding, surface it so the user can decide.

- Scope it to code you read during this review, not a general tech-debt sweep.
- Name the file and the concrete reason it would help (duplicated logic, fighting a convention visible elsewhere, hard to test as structured).
- List these under their own `## Follow-up suggestions (optional, non-blocking)` section, apart from the findings.
- Don't act on them yourself; that's the user's call.
