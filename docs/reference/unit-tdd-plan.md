# Unit-test TDD loop plan

This is the plan for a home-grown, hook-enforced unit-test TDD loop in claude-workflow.
It builds on [probity.md](probity.md), which describes the tool this borrows its ideas from, and it supersedes that document's §9.3 item 1 (ATDD out of scope) and its open questions where they are answered here.
Steps 1 to 3 are done: the experiments' results are under "Experiment results", the implementer now runs its own tests, and its rules live in the `implementing`, `acceptance-step` and `running-tests` skills.
Step 4 is built: the `unit-tdd` skill, the `hooks/tdd-judge` hook and the standalone `/workflow:tdd` command, tried in headless sessions on a throwaway repo.
Step 5 is built: `--tdd` on `/workflow:atdd-cycle` (with `--inline`), `/workflow:one-shot` and `/workflow:build`.
The build and a delegated ATDD step mark the session `--subagents-only`, so the user's own edits meanwhile aren't judged.
In the one-shot build nobody is watching, so an implementer that can't get past the judge gates `fail` with `return-to: tdd` and the loop escalates, rather than getting stuck.
The test-lint stage stays in the one-shot build as a final independent test and lint run, written to `test-lint.md` for the reviewer, with one fix round before the loop escalates.
Nothing else is built yet.

## Goal

An optional red → green → refactor loop at the unit-test level, enforced by a hook, that works in three places:

- the inner loop of an ATDD cycle's green and refactor steps;
- a one-shot change built by the autonomous loop;
- a standalone session, outside any workflow, for example to practise TDD and learn from it.

It is off by default everywhere.
Side-task never uses it.

## Decisions

1. The judge is an LLM, as in Probity, with no deterministic phase tracking.
2. Evidence of test runs comes from the session transcript, with no state file of our own.
3. The hook is a `PreToolUse` command hook shipped in this plugin's `hooks/hooks.json`, and it calls the judge with `claude -p`.
   There is no npm dependency and no external repo.
   The script is bash or python3 with the standard library only, so it runs wherever the plugin is installed.
4. The judge goes through Claude Code, so any model Claude Code can reach (Anthropic, Bedrock, or a gateway serving non-Claude models) can be the judge.
   The judge model is a new `judge` role in `config/default-models.json`.
5. There is no circuit breaker.
   The behaviour on a block is Probity's: the agent reads the reason and corrects course.
   When a human is watching, they can intervene in the conversation ("allow it"), and the judge treats that as authoritative.
   When no human is watching, the agent may get stuck, and that risk is accepted for now and handled outside this design.
6. The loop is one test at a time: each behaviour gets its own red, green and refactor.
   This holds in the one-shot build too, where the code design's Tests section is worked through one behaviour at a time.
7. The loop is turned on with a `--tdd` flag on `/workflow:one-shot` (or `/workflow:build`), on `/workflow:atdd-cycle`, and by a standalone command.
8. In an ATDD cycle the user chooses per run whether the green and refactor steps happen inline in the main session (to watch and learn) or are delegated to a subagent.
9. The rules live in skills, not in agent files, so the main session and a subagent load the same text, and the judge reads the same TDD rules the agent works by.
10. A test run counts as evidence whether the agent ran it directly or delegated it to a test-runner agent, as long as the result is in the transcript.

## Design

### The hook

- `hooks/hooks.json` gains a `PreToolUse` entry for `Write|Edit|NotebookEdit`, running one script (working name `hooks/tdd-judge`).
- The script exits 0 silently when TDD is not on for this run, so it costs nothing in sessions that don't use it.
- When it is on, the script reads the hook payload and:
  - skips files outside the configured scope (see "Scope" below);
  - computes the post-edit content of the file, and blocks if an `Edit`'s `old_string` can't be found;
  - reads the editing agent's own transcript, which is `transcript_path` in the main session and `<transcript_path without .jsonl>/subagents/agent-<agent_id>.jsonl` in a subagent;
  - keeps only `user` and `assistant` entries, because the transcript also holds bookkeeping entries such as `api-request-blob` and `queue-operation`;
  - pairs each `tool_use` with its `tool_result`, keeps the last N events and clips each one, as Probity does (10 events and 6000 characters are Probity's defaults);
  - reads a delegated test run's report from the `Agent` tool result when the subagent ran in the foreground, or from the `<task-notification>` user message when it ran in the background;
  - builds one prompt from the role, the TDD rules from the `unit-tdd` skill, the recent events, the current file and the pending content;
  - calls the judge and maps its verdict to allow (silent exit 0) or deny (with the reason).
- Every failure blocks: an unparsable payload, a judge call that fails or times out, or a verdict that can't be parsed.
- The script writes an optional debug trace of each decision, its timing and the judge's token use.

### Calling the judge

internal-products already runs Probity with its own `claude -p` validator, because the Agent SDK's `settingSources: []` drops the `apiKeyHelper` and model settings the Bedrock proxy needs.
That validator's flags are the starting point:

```
claude -p --output-format json --max-turns 1 --tools "" --no-session-persistence \
  --setting-sources user --strict-mcp-config --disable-slash-commands \
  --system-prompt "<judge role>" --effort low --model <judge>
```

`--system-prompt` and `--strict-mcp-config` are not in internal-products' validator, and they matter.
Without them the judge loads the user's `CLAUDE.md`, memory, skill listing and MCP instructions: about 89k input tokens and $0.22 per verdict on Haiku, against about 2.6k tokens, $0.007 and 2.4 seconds with them.
`--bare` would trim more, but it can't authenticate against the Bedrock proxy, so it is not an option.
It runs from a temp directory, so the repo's `CLAUDE.md` and project settings are not loaded into the judge.
The prompt goes in on stdin, and the verdict is parsed from the JSON result, tolerating code fences.
`--json-schema` could enforce the verdict's shape instead, which is worth trying in step 4.
The script sets an environment variable for the subprocess, and the hook exits at once when it sees it, so the judge can never be judged.

### The judging rules

The rules text lives in the `unit-tdd` skill and is read by both the agent and the judge.
It starts from Probity's default rules and judging principles (probity.md §4.3 and §4.4), adapted to this repo's wording.
On top of them:

- A test-runner report in the transcript that names the failing test and its failure kind counts as an observed red, and a passing report counts as an observed green.
- A failing acceptance test does not stand in for the unit test of the code being written, because acceptance tests are the outer loop.
- A repo can extend the rules text for its own setup, such as its test-runner agent, as internal-products does today in `probity.config.ts`.
  It goes in the `rules` field of the repo's `workflow-tdd.json` (see "Scope").
- In a subagent's transcript the user-role messages are the spawning agent's task, not a human, so the hook labels them as such and the judge lets only a human's message overrule it.
  The first subagent test showed why: the judge let an edit through because the parent agent's prompt said to skip tests.

### Scope

The rule only judges files in scope, for example `**/*.py` without migrations, acceptance-test directories and generated files.
The globs and the rules extension live in `workflow-tdd.json` at the repo root, which is personal and kept out of git by the user's global gitignore, in place of `probity.config.ts`.
Its fields are `files` (globs relative to the repo root, where a leading `!` excludes), and the optional `rules`, `model`, `maxEvents`, `maxContentChars`, `timeoutSeconds` and `debug`.
Without the file the hook judges nothing.

### Modes

| Where | Who edits | Human watching | On repeated blocks |
| --- | --- | --- | --- |
| Standalone | main session | yes | the human intervenes |
| ATDD cycle, inline | main session | yes | the human intervenes |
| ATDD cycle, delegated | subagent | no, but the session is interactive | the subagent stops and reports, and the session asks the user |
| One-shot build | implementer subagent, inside the autonomous loop | no | the agent gates `fail` with `return-to: tdd`, and the loop escalates |

The hook itself behaves the same in every mode.
Only the surrounding agent instructions differ: a delegated ATDD step is told to stop and report when it can't see how to comply.

### Turning it on

The `--tdd` flag has to reach the hook, which only sees the hook payload and the files on disk.
`agent_type` can't carry the mode, because the ATDD cycle runs inline or delegated.
The command writes a marker for the run, keyed by session id, and the hook checks for it.
A subagent's hook payload carries the parent's `session_id` (see "Experiment results"), so one marker covers the main session and every subagent it spawns, inline or delegated.
The command gets the id from `CLAUDE_CODE_SESSION_ID`, which Claude Code sets in the Bash tool's environment.
Agents spawned by a workflow carry the parent's `session_id` too, with `agent_type` `workflow-subagent`, and their transcripts are under `subagents/workflows/<run id>/`.

### Skills instead of a thick implementer

[agents/implementer.md](../../agents/implementer.md) today is two roles behind a switch: the one-shot contract and "An acceptance change".
Its content moves into skills:

- `implementing`: scope, conventions, migrations and test quality, which every mode needs;
- `acceptance-step`: protected paths, the domain-language rules, outside-in green, the refactor step and the append-only `implementation.md`;
- `unit-tdd`: the red → green → refactor discipline, which is also the judge's rules text;
- `running-tests`: when to run tests directly and when to delegate, and how to capture output, moved out of [agents/test-runner.md](../../agents/test-runner.md).

The implementer becomes a thin agent that sets the tools and model and loads the skills its prompt names.
The one-shot build names `implementing` and its design contract, a delegated ATDD step names `implementing` and `acceptance-step`, and both add `unit-tdd` when TDD is on.
An inline ATDD step and the standalone command load the same skills in the main session.

### Running tests: direct or delegated

The choice is by weight, not by test type, and the agent makes it by the `running-tests` skill's rule:

- Run directly for a focused run of one test, one file or one scenario, with short output, and when the human wants to see the failure.
- Delegate to a test-runner when the output is large or not needed in the context: scoped or full suites, linters, several tools at once, slow runs.
- Always follow the repo's own test-running skill first (for example internal-products' `peel` skill and its `peel-runner` agent), and fall back to this plugin's test-runner only when the repo has none.
- Capture long output to a file and read the failure block, because the judge clips each event and a clipped assertion line can't be judged.

`TEST_SCHEMA`'s failures gain a failure-kind field (`assertion` or `error`, for import, syntax, fixture or signature errors), so "failing for the right reason" doesn't depend on parsing an error string.

## Changes by file

- `hooks/hooks.json` and a new `hooks/tdd-judge` script.
- `config/default-models.json` gains a `judge` role.
- New skills: `implementing`, `acceptance-step`, `unit-tdd`, `running-tests`.
- `agents/implementer.md` becomes the thin agent, and gains the `Agent` tool so it can delegate heavy test runs.
- `agents/test-runner.md` loses its capture instructions to `running-tests`, stops making lint fixes, and reports the failure kind.
- `workflows/autonomous-loop.js` drops the separate test-lint stage and its retry loop once the implementer runs its own tests, and passes the TDD flag through.
- `commands/one-shot.md`, `commands/build.md` and `commands/atdd-cycle.md` gain `--tdd`, and the ATDD cycle gains the inline or delegated choice.
- A new standalone TDD command.
- The conventions reference, the `state.json` schema and the reviewer, where they assume a test-lint stage.

## Steps

1. Run the experiments, in a throwaway hook outside this repo:
   - whether a hook firing inside a subagent gets the subagent's own `transcript_path` or the parent's;
   - how far the transcript lags the live session when the hook reads it;
   - whether a subagent's hook payload carries the parent's `session_id`;
   - whether a subagent (the implementer) can spawn another (the test-runner);
   - that the `claude -p` flags above reach the Bedrock proxy and never trigger the plugin's own hooks.
2. Let the implementer run its own tests and remove the test hand-off, as its own change (probity.md §9.3 items 2 to 4, refined by "Running tests" above).
3. Extract the skills and thin the implementer, as its own change, with no behaviour change.
4. Build the hook, the judge call and the `unit-tdd` rules, tried first in the standalone command.
5. Add `--tdd` to the ATDD cycle, with the inline or delegated choice, then to the one-shot build.
6. Collect real transcripts from runs, labelled pass or violation, to judge the judge.
7. Once this works, remove Probity from the laptop: the entry in `~/.claude/settings.json`, the plugin and its marketplace, the global `@nizos/probity` npm package, and `probity.config.ts` in internal-products.

## Experiment results

Step 1 ran on 2027-01-02 on Claude Code 2.1.358, with a logging `PreToolUse` hook in a throwaway project and headless `claude -p` sessions.

- A hook firing inside a subagent gets the parent's `transcript_path` and `session_id`, plus `agent_id` and `agent_type`, which the main session's payload lacks.
- The subagent's own transcript is at `<session>/subagents/agent-<agent_id>.jsonl`, next to an `agent-<agent_id>.meta.json` that records `parentAgentId` and `spawnDepth`.
- The transcript doesn't lag in the way that matters: the `tool_result` of the call just before the edit is always on disk when the hook fires, in the main session and in subagents.
  The pending edit's own `tool_use` is sometimes written and sometimes not, so the hook takes the pending content from the payload, never from the transcript.
- A subagent can spawn another subagent: a general-purpose agent spawned one at depth 2, whose edit reached the hook with its own `agent_id`.
- The judge flags reach the Bedrock proxy once `--system-prompt` and `--strict-mcp-config` are added, as "Calling the judge" describes.
  Installed plugins' hooks, this plugin's included, are registered in the judge process, but with `--tools ""` no `PreToolUse` can fire, and the env-var guard covers the rest.

## Open questions

- Whether the refactor check at the green-to-red boundary (probity.md §4.3) is wanted in the one-shot build.
