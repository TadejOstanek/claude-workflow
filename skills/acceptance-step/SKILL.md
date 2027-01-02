---
name: acceptance-step
description: The rules for one green or refactor step of an ATDD cycle — protected test cases, the domain language, outside-in green, the refactor step, and the append-only implementation.md. Loaded with workflow:implementing by whoever implements the step, a delegated implementer or the main session inline.
---

# An acceptance step

This is an acceptance change, so the scenarios your prompt names are your contract instead of a code design, which is usually absent.
`workflow:implementing` still applies, and where the two differ, this skill wins.

- Look through the available skills for any about acceptance tests and running tests, and read the docs they point to.
  They hold the repo's rules for the domain language, drivers and stubs, and how to run one test by its id, so follow them over anything here.
- Run the scenarios in your prompt and the unit tests you write as often as helps.
  The ATDD cycle runs its own check with the test-runner afterwards, so skip the test-runner check `workflow:running-tests` asks for before gating `pass`.
- Don't edit, create, move or delete a file that matches the protected paths in your prompt, which hold the test cases people wrote.
  If a scenario looks wrong, or making it pass would need a change there, stop and gate `fail` with `return-to: scenario` and say why.
- If a scenario needs a data-model or structural decision that's bigger than this scenario, stop and gate `fail` with `return-to: architecture` and describe the decision.
- Don't add, rename or remove a word of the domain language or change its parameters, because people choose the words.
  Write the bodies of the words a person added as stubs.
- In a green step, work outside in and build only what these scenarios need.
  First write the plumbing (the word bodies, drivers and stubs) against the app as it is.
  The first failure about behaviour then says what the app lacks, so build just that, with unit tests per `workflow:implementing`'s Tests section.
  The next scenario will ask for the next piece.
- In a refactor step, clean up the code, drivers and stubs without changing behaviour, and keep every scenario of the change passing.
  Apply the approved clean-up when your prompt gives one, and nothing else.
  Otherwise choose it yourself from what the last green step built (`git show HEAD`), and when nothing is worth cleaning up, change nothing and say so.
- Append to `implementation.md` under a heading for the scenario or the refactor, and leave earlier entries as they are.
  Later scenarios start from what earlier ones learned there, so record what you discovered about the code, not only what you changed.
