---
name: reviewing-acceptance-tests
description: Reviews a pull request that adds or changes ATDD acceptance tests (test cases, a domain-specific language, protocol drivers, stubs) together with the app code behind them. It judges the domain language, whether the drivers are strong and simple, whether the tests assert outcomes instead of screens, and the data model. Read-only, never edits test cases or posts comments.
when_to_use: User asks to review a PR, branch or diff that touches acceptance tests, DSL words, protocol drivers or external-system stubs, or asks whether acceptance tests, drivers or domain language are right; user mentions ATDD, executable specs or a four-layer acceptance setup.
---

# Reviewing acceptance-test PRs

Goal: judge whether the acceptance layer of a change specifies behaviour in the domain's words, is cheap to keep, and survives a UI redesign.
Then judge the data model and app code underneath it.
The acceptance layer comes first and gets the most attention, because it is the human-owned definition of done.

This is a read-only review.
Report in the terminal.
Don't edit files, don't post PR comments, and never edit the human-owned test cases, even to show a fix.
If the user wants a change, describe it in the reply.

## Setup

1. Find the repo's own rules before reading the diff, and follow them over the defaults below when they differ.
   Look for an acceptance README (`acceptance/README.md` or similar), a skill about acceptance tests under `.claude/skills/`, and the repo's `CLAUDE.md`.
2. Fetch the PR: body, file list, CI status and the existing human review comments (`gh pr view`, `gh api repos/<owner>/<repo>/pulls/<n>/comments`).
   Don't repeat a point someone already raised, and don't re-raise what the author calls intentional.
   Bot review comments are not needed unless the user asks for them.
3. Read the whole diff, then the code around it that the diff leans on: the models, templates, drivers and the neighbouring domain it claims to mirror.
   Before saying something is unused, missing or equal to something else, grep for it or open the code.

## Review order

Test cases, DSL, drivers, data model and app code, unit tests.

### 1. Test cases

- Could the least technical person who understands the domain read each test and follow it?
  Flag URLs, element names, and words like button, modal, row or line.
- Does each test perform the action and then assert the outcome?
  Flag words that check what a screen offers (`can_*`, `cannot_*`, `offers`, "has a button") and words that only read a lookup.
- Does it assert the system's state and not only the screen?
  For example, that no order exists in the other system, and not only that the page says "not assigned".
- Does it assert a domain concept and not a UI layout?
  A quantity or a status is a domain fact.
  The number of table lines, columns and groupings are UI decisions that must survive a redesign.
- Map every claim in the PR body to a scenario or a unit test.
  List the claims that have neither.
- Look for interaction scenarios with behaviour that already exists: data that already lives in another system, older records, another feature writing the same thing.
- Judge test economy.
  Tests that share setup and one criterion may belong together, and a test that packs two criteria may need splitting.
- Check that the test name matches what the test does.
  For example, a draft order is not "the hub orders it".
- Parameters are passed by keyword.
  A "type" is a parameter, never a naming convention inside a string.
  Defaults are domain defaults (a quantity of one), and a quantity is always asserted.

### 2. DSL

- It knows nothing about the framework, the URLs or the screen.
- One noun has one spelling across all words.
- Optional parameters carry the detail and defaults fill in the rest.
- A word that sets up state or performs an act is a plain domain verb, and every word that checks something starts with `assert_`.
- Vocabulary belongs to the humans.
  Flag wording problems and propose alternatives in the reply, and don't decide for them.

### 3. Drivers

- They talk to the public interface only: URL names through the framework's reverse, no imports of the app's views, forms or lib code, and enums imported from the model module.
- Each domain act has one verb and one driver method.
  A `try_*` twin of an act is a smell, because nothing guarantees it runs the same code as the passing one.
- A driver performs an act or reads state for an `assert_` word.
  It fails only when it cannot reach the app at all.
  It does not fail because the app refused, and not because the app did not offer the item.
  If there is no way to do the act, the act is a no-op, and the scenario asserts that nothing happened.
  Acceptance tests do not care about the app's reason for a refusal.
- A negative scenario gets its control from the same verb succeeding in the passing scenarios.
  A refusal word such as `assert_cannot_<act>` is only for when the refusal itself is the requirement.
- Ask of every new HTML parser or scrape: is it needed, or can the assertion read state some other way (the template context, an existing page, another URL that shows the state)?
  Prefer one small shared parser over several.
- Flag fragile coupling: string splitting where URL resolving would do, hardcoded form field names the page already shows, dictionary keys that can silently collide, tag-depth counting, and detecting a refusal by scraping an alert.
- Setup goes through real entry points, and it is read back where a silent success would hide a wrong result.
- Implementations of one driver interface share method names, and the interface docstrings describe behaviour in domain terms.

### 4. Data model and app code

- Does the change reuse what exists?
  Grep for the callers of methods the diff replaces or bypasses, and flag the ones left with no caller.
- Compare the behaviour with the neighbouring domain it claims to mirror.
  Open the code that a docstring or the PR body cites, and verify the claim.
- Is anything derived at read time that should be stored, or stored in two places?
  What happens to existing rows, and to rows whose source data changes later?
- Look at check-then-act ordering.
  Is a guard evaluated outside the lock or transaction that protects the write?
  Is there something the database cannot enforce that the code has to?
- Check the repo's `CLAUDE.md` rules for naming, view thickness, where validation lives, caching, authorization and audit logging.

### 5. Unit tests

Check them against the repo's own testing rules: how test classes and methods are named, whether data is built inline, which mocking library is used, enums instead of plain strings, no re-testing of a lower layer, and no tests of config or the framework.

## Report

Group the findings under data model, test cases, DSL, drivers and nits.
For each finding give where it is, what is wrong, why it matters, and a suggested direction.
Mark each one as a defect, a question for the author, or a taste call.
Put the findings that could change behaviour or the spec first.
Say what you did not verify, and whether you ran anything.
End with the three to five asks that should block the merge.
Note what is done well in plain sentences, briefly.
