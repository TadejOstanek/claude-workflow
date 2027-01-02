---
name: unit-tdd
description: The red → green → refactor discipline at the unit-test level, one test at a time, which a hook enforces when TDD is on for the session. Its Rules section is also what the TDD judge reads, so the agent and the judge work by the same text. Load it when TDD is on, in the main session or in the implementer.
---

# Unit-test TDD

TDD is on for this session, so a hook judges every edit to a file in the repo's TDD scope before it lands.
The judge reads the Rules section below and the last few tool calls and results of whoever is editing, and blocks an edit that breaks them.

## Working the loop
- Work one behaviour at a time: write one test, watch it fail, make it pass with the least code, then clean up, and only then write the next test.
  When a code design lists several test behaviours, take them one at a time in this loop.
- Run the test after writing it, and make sure its failure is in your transcript before you touch production code, because the judge can only see what is there.
  A test-runner's report counts when it names the failing test and its failure kind.
- Keep the failure readable: capture long output to a file per `workflow:running-tests` and show the failure block, because the judge clips each event.
- Run the tests again before you refactor, so the judge sees they were green.
- When an edit is blocked, read the reason and correct course rather than retrying the same edit.
  A user in the session can overrule the judge by saying so, and the next attempt then passes.
  If no user is there and you can't see how to comply, stop and report the block as your instructions say.

## Rules
Across all phases, deleting code, tests or helpers never needs a failing test.

### Red
- A single write adds at most one new test, counted by comparing the current file with the pending content.
- Adding a test is itself the red step and doesn't need to be observed failing first, unless the previous green left an obvious refactor undone.
- A test that drives new behaviour must be observed failing for the right reason, an assertion rather than a syntax or import error, in an earlier test run before any production code for it is allowed.
- A test that captures existing behaviour may pass immediately: characterisation tests, a test at a new layer over code already covered by units, and pinning tests written before a refactor.
- Scaffolding edits in test files, such as imports, helpers and fixtures, need no failing test.

### Reaching a clean red
- If the test fails before reaching an assertion, for example on an unresolved import or symbol or a signature mismatch, a placeholder stub may be added.
- A valid stub makes the symbol exist without implementing the asserted behaviour, for example by returning a literal the assertion will reject, or raising `NotImplementedError`.
- A stub step must not implement the asserted behaviour.

### Green
- The implementation must not exceed the minimum needed to make the observed failing test pass.
- Functions, classes or branches the failing test doesn't need count as over-implementation.
- A scaffolding step waiting for a later write in the same change is a transient state, not over-implementation.

### Refactor
- Refactoring needs no failing test, provided the relevant tests were passing before it began.
- Allowed: extracting helpers whose behaviour is already covered elsewhere, lifting test setup into helpers, adding types and constants, renaming, restructuring control flow, removing dead code, and reorganising or deleting redundant tests.
- Extracting a helper whose behaviour appears nowhere else is new behaviour and needs a failing test first.
- The refactor is checked at the green-to-red boundary: writing the next test may be blocked when the previous green left a refactor that is unmistakable and clearly without downside.
  The bar is deliberately high, because forcing abstractions the judge can't see the cost of risks needless indirection.

### Evidence
- A test run counts whether the editor ran it directly or delegated it to a test-runner agent, as long as the result is in the transcript.
- A test-runner report that names the failing test and its failure kind counts as an observed red, and a passing report counts as an observed green.
  A failure of kind `assertion` is a failure for the right reason, and a failure of kind `error` is not.
- A failing acceptance test does not stand in for the unit test of the code being written, because acceptance tests are the outer loop.
