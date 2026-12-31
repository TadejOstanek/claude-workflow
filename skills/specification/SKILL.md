---
name: specification
description: Methodology for the workflow's spec stage — establish the why and the testable acceptance criteria of a change with the user before any code or design, or for an ATDD change the why and its scenarios. Use when running /workflow:propose, or brainstorming a scenario in /workflow:atdd-cycle.
---

# Specification stage

Goal: reach shared understanding of why and what, not how, so that only what's actually needed gets built.
`/workflow:propose` (for a one-shot change) or `/workflow:atdd-cycle` (for an ATDD change) writes the result to `.workflow/<feature>/<change-slug>/spec.md`.
It runs for every change, technical or behavioural; the change type sets the altitude of the acceptance criteria.

## Method
- Orient first.
  Read `references.md` if it exists; otherwise this stage seeds it.
  Find the files and symbols this change touches with `codegraph_explore` (`mcp__codegraph`) when the repo has a `.codegraph/` directory, else `orchestration:lookup`/`investigate` or grep.
  Read repo documentation (README, docs/, specs/, other markdown) for business context.
- Record every relevant file or symbol in `references.md` as you go, so later stages don't re-discover the same code.
- Then discuss the Why and the Acceptance Criteria with the user together.
  Ask until the goal and business context are clear, and challenge assumptions where the stated need and the real need may differ.
  `orchestration:request-clarification` can help structure the questioning.
- If relevant information likely lives elsewhere (another repo, a ticket, a doc, a person), ask the user for a pointer rather than guessing.
- Code is for grounding facts, not design: keep field names, function names and internals out of `spec.md`.

## An ATDD change
When the change's `flow` is `atdd-cycle`, the spec is the acceptance tests people write, and this method helps them write those tests.
Orient and talk through the Why as above, then work on the scenarios with the user.
- Before talking about scenarios, look through the available skills for any about acceptance tests, and read whatever docs they point to.
  They hold this repo's rules for test cases and the domain language, and what you may and may not write, so follow them over anything here.
- People write the test cases, and you never write or edit a test case file.
  Brainstorm in the reply instead: which scenarios the change needs, what each one is about, and which words of the domain language they could use.
- Start from what the user wants to achieve and what the system should then do, in their words.
  When a draft scenario describes the screen instead (a button, a click, what a page lists), point it out and ask what the user is trying to do.
- Add each scenario you agree on to `spec.md`'s Scenarios list, without a test id at first.
  When the user has written a test case, add its id to the entry, after checking that the test exists.
- A requirement that no user can reach doesn't belong in a scenario.
  Tell the user, and record it in the Why as something unit tests will cover, so it isn't dropped.
- `/workflow:atdd-cycle` comes back here before each new scenario, so plan the next one in light of what the built ones taught, and don't remove or uncheck a checked scenario unless the user asks.

## Don't drop a requirement
Record everything the user gives you (a constraint, an acceptance criterion, a non-goal, a whole detailed spec) completely and explicitly in `spec.md`.
Don't merge it away, generalise it or summarise it into something vaguer.
`spec.md` is the contract every later stage and the final review are checked against, so a criterion left out here never gets built or checked.
Prefer specific, testable conditions over vague outcomes, and keep the wording tight without cutting criteria.

## Write at the right altitude

### Behavioural change
Describe what the system does for actors, not how the code achieves it.
A spec that survives a full data-model refactor is at the right level; one that needs updating whenever a field is renamed is too low.

Keep domain vocabulary, the language of the problem:
- Entity names that actors use: *print job*, *blank variant*, *order line*, *hub*
- Status names when they are domain concepts: *queued*, *done*, *cancelled*
- Actor actions: *"an operator records units printed"*, *"a manager sets priority"*
- Observable outcomes: *"the job completes"*, *"blank stock is released"*, *"the queue refreshes"*

Remove implementation vocabulary, the language of the solution:
- Field names: `printed_qty`, `target_qty`, `base_variant`, `order_variant`
- Method or function names: `produce()`, `commit_custom_inventory()`, `cancel_queued_for_variant()`
- Error class names: `PrintJobNotQueuedError`, `InsufficientBlankAvailabilityError`
- Internal constants or reason codes: `ADJ-PRINT-JOB`, `HX-Trigger: print-recorded`
- ORM or HTTP internals: `select_for_update`, query parameter names, response header names

The test is whether someone who has never read the codebase could understand every criterion from domain knowledge alone.

### Technical change
For a refactor, code organisation, infra/CI or dependency change with no observable behaviour change, write the criteria as verifiable engineering facts instead.
For example "the endpoint returns 429 after 5 requests/sec", "the module no longer imports from `legacy_utils`", "a request under load sheds the oldest queued item first".
They are still declarative facts, not a step-by-step TODO, which belongs in `code-design.md`.
For a pure refactor, also state the externally observable behaviour that must stay unchanged.

### Retroactive specs
When documenting existing behaviour, extract it from the code and tests, then translate it to the right altitude.
Existing tests make good anchors: mirror their intent, not their syntax.

## Output: `spec.md`
```
## Why
<context/motivation — why this exists, what's broken or missing today>

## Acceptance Criteria
- [ ] <declarative fact that will be true of the finished state>
- [ ] <...>
```
Acceptance criteria use checkboxes per `workflow:workflow-conventions`.
Add no other sections.

## Output: `spec.md` for an ATDD change
When the change's `flow` is `atdd-cycle`, the human-written acceptance tests are the spec of record, and `spec.md` only points at them:
```
## Why
<context/motivation — why this exists, what's broken or missing today>

## Scenarios
- [ ] <what the scenario is about, in domain words> — `<test id, e.g. a pytest node id>`
- [ ] <...>
```
There is one entry per scenario in this change.
An entry may have no test id yet while the scenario is planned, and gets one once a person has written the test case.
A checked entry is a scenario that passes, and `/workflow:atdd-cycle` ticks it when that scenario turns green.
Never restate the steps or the assertions of a test case here, because the test case is the source of truth and a copy goes stale.

## Output: `references.md`
A minimal, append-only pointer list, one line per entry:
`- <path>[:<symbol>] — <one-line why it's relevant> (propose)`.
Seed it with what you found while orienting.
Later stages append their own lines tagged with their stage name, and don't rewrite or prune another stage's lines.

## Done when
`spec.md` and `references.md` both exist.
For an ATDD change, `spec.md` needs a Why and at least one scenario.
