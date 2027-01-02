---
description: Turn the hook-enforced unit-test TDD loop on or off for this session, outside any workflow, to work test-first with a judge checking each edit. Blank shows whether it's on.
argument-hint: [on | off] — blank for status
---

# /workflow:tdd

When TDD is on, a `PreToolUse` hook sends every edit to a file in the repo's TDD scope to an LLM judge, which blocks edits that break the red → green → refactor rules.
It holds for this session and every subagent it spawns, until `/workflow:tdd off` or the session ends.

Input: `$ARGUMENTS`, one of `on`, `off` or blank.

## Blank
Run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge status` and report it, with the repo's `workflow-tdd.json` scope if there is one.

## On
1. Look for `workflow-tdd.json` at the repo root.
   If it's missing, the hook judges nothing, so propose one from the repo's languages and layout and write it once the user agrees:
   ```json
   {
     "files": ["**/*.py", "!**/migrations/**", "!acceptance/**"],
     "rules": "Project-specific rules the judge adds to the unit-tdd rules, such as how this repo's test-runner reports a run."
   }
   ```
   `files` are globs relative to the repo root, where a leading `!` excludes.
   `rules`, `model` (the judge model, defaulting to the `judge` role in `${CLAUDE_PLUGIN_ROOT}/config/default-models.json`), `maxEvents` (10), `maxContentChars` (6000), `timeoutSeconds` (120) and `debug` are optional.
   The file is personal, so tell the user to add `workflow-tdd.json` to their global gitignore rather than committing it.
2. Run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge on`, which marks this session by `CLAUDE_CODE_SESSION_ID`.
3. Load the `workflow:unit-tdd` and `workflow:running-tests` skills, and work by them for the rest of the session.
4. Tell the user TDD is on and what the scope is, and that they can overrule a block by telling you to allow it.
   With `debug` set, or `WORKFLOW_TDD_DEBUG=1` in the environment, each verdict is logged to `/tmp/claude-workflow-tdd/<session id>.log`.

## Off
Run `${CLAUDE_PLUGIN_ROOT}/hooks/tdd-judge off` and say that edits are no longer judged.
