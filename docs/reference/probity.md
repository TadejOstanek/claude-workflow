# Probity reference

This is a handover document about [nizos/probity](https://github.com/nizos/probity), written as input for planning a similar TDD-enforcement approach in this repo.
It describes how Probity works in general and how its TDD rule works in particular.
The last section maps the ideas onto claude-workflow and lists open questions, but it does not propose a design.

Scope: the goal is to enforce unit-test TDD on the implementer, with hooks.
The ATDD cycle is out of scope and will not use hooks, because its red, green and refactor steps are already driven by the workflow itself.

Read at commit `17312cb` (2026-12-31), package version 1.10.1, MIT licensed.
Everything below comes from the README, the `docs/` pages, the ADRs and the source in `src/`, unless it says "unverified".

## 1. What Probity is

Probity is a policy engine that sits between a coding agent and the codebase.
It runs as a `PreToolUse` hook, so it sees every file write and shell command before it happens.
It checks the action against a list of rules, and either lets it through or blocks it with a reason the agent reads and reacts to.

The headline rule is `enforceTdd()`.
It blocks production code until a failing test has been observed in the session, blocks implementation beyond the minimum needed to pass that test, and blocks starting the next test when an obvious refactor was skipped.
The other rules are small and deterministic: forbid a command pattern, forbid a content pattern, require a prior command (for example lint before commit), and enforce filename casing.

It is the successor to `nizos/tdd-guard`, which needed a per-framework test reporter to write test results to disk.
Probity drops the reporters by reading the agent's own session transcript instead.

Supported agents are Claude Code, Codex, GitHub Copilot CLI, plus adapter folders for Antigravity CLI and Copilot Chat in the source tree.
One `probity.config.ts` works for all of them.

## 2. The request lifecycle

For one tool call, in Claude Code:

1. Claude Code is about to run a `Bash`, `Write`, `Edit` or `NotebookEdit` tool call and fires the `PreToolUse` hook.
2. The hook command is `npx @nizos/probity --agent claude-code`.
   It receives the hook payload as JSON on stdin (up to 10 MiB).
3. The CLI finds and loads `probity.config.*` by walking up from the current directory.
   If none exists it fails closed and blocks.
4. The vendor adapter parses the payload into one or more canonical `Action`s.
   An `Edit` becomes a `write` whose content is the full post-edit file, computed by reading the file from disk and applying the substitution.
   Tools the adapter doesn't model (Read, Grep and so on) become a no-op `command` that no rule matches.
5. The engine runs each matching rule against each action, in order, and stops at the first violation.
6. For an AI rule, the engine hands the rule a context with a validator (`ctx.agent.reason`), the session history (`ctx.rawHistory`, `ctx.history`), and a safe file reader (`ctx.readFile`).
7. The adapter turns the decision into the vendor's response.
   On a block it prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Probity: <reason>"}}`.
   On allow it prints nothing and exits 0, which leaves Claude Code's normal permission flow in charge, so Probity never auto-approves anything.
8. Claude Code shows the reason to the agent, which then corrects course.

Every failure mode blocks rather than allows: an unparsable payload, a missing config, a rule that throws, a rule that returns something off the contract, an `Edit` whose `old_string` can't be found.

## 3. Architecture

### 3.1 Module layout

```
src/
  types.ts            canonical types: Action, Decision, RuleResult, Verdict, RawSessionEvent, SessionEvent
  bin.ts, cli.ts      stdin/argv handling, dispatch, fail-closed wrapper, "Probity: " branding of reasons
  config.ts           walk-up discovery and loading of probity.config.*
  engine.ts           evaluate(): run rules, short-circuit on violation, build a trace
  registry.ts         wires each vendor to its adapter, agent, transcript reader, classifier
  rules/              built-in rules, the rule contract, matchers/ (ast-grep test-node detection)
  vendors/            shared adapter contract, applyEdit, to-verdict, path helpers
    claude-code/      adapter.ts, agent.ts, transcript.ts, event.ts
    codex/ github-copilot/ github-copilot-chat/ antigravity-cli/
hooks/hooks.json      Claude Code plugin hook registration
.claude-plugin/       plugin.json + marketplace.json
docs/adr/             ten architecture decision records
```

### 3.2 The contracts

An `Action` is either `{ kind: 'write', path, content }` (path absolute POSIX, content the full post-edit body) or `{ kind: 'command', command }`.

A `Rule` is a function `(action, ctx?) => RuleResult | Promise<RuleResult>`, where a result is `{ kind: 'pass' }` or `{ kind: 'violation', reason }`.
Rules are created by factory functions such as `enforceTdd(options)`, which return the rule function.

The adapter contract has three parts: `parseAction(payload)`, `toResponse(decision)` and an optional `sessionPath(payload)`.
For Claude Code, `sessionPath` just returns the payload's `transcript_path`.

The AI validator contract is one method, `reason(prompt) => Promise<Verdict>`, where a verdict is `{ kind: 'pass' | 'violation', reason }`.
A config can replace the default validator with its own implementation of that method.

### 3.3 The decisions that matter (from the ADRs)

ADR-0001: each vendor gets an adapter acting as an anti-corruption layer, so rules only ever see canonical actions.

ADR-0003: session history is read from the host's transcript and Probity keeps no state of its own.
The AI path receives the raw vendor-shaped events, with tool names, inputs and outputs untouched, because the validating model was trained on real transcripts and normalising them would only degrade its signal.
Deterministic rules use the normalised `ctx.history()` view instead, because code needs vendor-neutral semantics.

ADR-0007: edits are normalised to full-file writes.
Normalisation happens where the question is about the result (TDD cares about the file after the edit), and not where the question is about context.
It fails closed if the substitution can't be computed.

ADR-0006: the fast path's per-language test detection uses `ast-grep` language packages as optional peer dependencies.
A missing package silently falls back to the AI path.

ADR-0009 and ADR-0010: the engine returns an outcome with a trace, and validates rule results at the contract boundary so a malformed result becomes a block.

ADR-0002 and ADR-0005: the config is found by walking up from the working directory, and `files` globs are anchored at the config file's directory, not the session's.
This matters for monorepos and for sessions started in a subfolder.

### 3.4 How the validator is called (Claude Code)

`vendors/claude-code/agent.ts` calls the official `@anthropic-ai/claude-agent-sdk` `query()` with a single turn, thinking disabled, no tools, no settings sources, `persistSession: false` and `permissionMode: 'dontAsk'`.
So the validator is a fresh, tool-less, one-shot model call that reuses the user's existing Claude login and needs no API key.
It can't recurse into Probity's own hook, because it loads no settings and has no tools.
The reply text is parsed into a verdict by `to-verdict.ts`, and token usage per model is attached for the `--debug` trace.

### 3.5 How session history is read

`vendors/claude-code/transcript.ts` reads the session's JSONL transcript and pairs each `tool_use` block with its `tool_result` by id.
User text blocks become `prompt` events, and tool uses become `action` events carrying tool name, input and output.
`trimHistory` then keeps the last `maxEvents` events (default 10) and clips any single event's text to `maxContentChars` (default 6000), keeping head and tail with a marker in between.

Because the history comes from the transcript, any test runner in any language works, as long as the agent ran it through a tool call and its output appears in the result.

## 4. `enforceTdd()` in detail

### 4.1 Control flow

```
enforceTdd(action, ctx):
  if action is not a write            -> pass
  before = ctx.readFile(action.path)  (present | absent | unknown)
  if fastPath and exactly one new test node is added in a recognised language -> pass (no AI)
  if no validator available           -> violation
  events = trimHistory(ctx.rawHistory(), window)
  prompt = role + inputs + TDD rules + recent session + current file + pending action + response format
  verdict = ctx.agent.reason(prompt)  -> pass or violation(reason)
```

So the rule itself is a prompt builder plus a verdict mapper.
All the judgement lives in the prompt, and there is no deterministic phase tracking, no state machine and no parsing of test output.

### 4.2 What the validator sees

Three inputs, as sections of one prompt:

1. The recent session: the last 10 events, formatted as `User: <text>` for prompts and `<tool>(<input json>) → <output>` for tool calls.
2. The current file content, or the marker `(file does not exist)` or `(current file content unavailable)`.
3. The pending action: the file path and the post-edit content (or a patch, in agents that send patches).

It judges the difference between the current file and the pending content, not the resulting file as a whole.

### 4.3 The default rule text

The rules string is `DEFAULT_TDD_RULES` in `src/rules/enforce-tdd.ts`.
The role and judging principles (`PROCESS_INSTRUCTIONS`) stay fixed, and only the rules text is replaceable.

Across all phases, deleting code, tests or helpers never needs a failing test.

Red:
- A single write adds at most one new test, counted by comparing the current file with the pending content.
- Adding a test is itself the red step and doesn't need to be observed failing first, unless the previous green left an obvious refactor undone.
- A test that drives new behaviour must be observed failing for the right reason (an assertion, not a syntax or import error) in an earlier test run before any production code is allowed.
- A test that captures existing behaviour may pass immediately: characterisation tests, a test at a new layer over code already covered by units, pinning tests written before a refactor.
- Scaffolding edits in test files (imports, helpers, fixtures) need no failing test.

Reaching a clean red:
- If the test fails before reaching an assertion (unresolved import or symbol, signature mismatch), the agent may add a placeholder stub.
- A valid stub makes the symbol exist without implementing the asserted behaviour, for example returning a literal the assertion will reject, or throwing `not implemented`.
- A stub step must not implement the asserted behaviour.

Green:
- The implementation must not exceed the minimum needed to make the observed failing test pass.
- Functions, classes or branches the failing test doesn't need count as over-implementation.
- A scaffolding step waiting for a later write in the same change is a transient state, not over-implementation.

Refactor:
- Refactoring needs no failing test, provided the relevant tests were passing before it began.
- Allowed: extracting helpers whose behaviour is already covered elsewhere, lifting test setup into helpers, adding types and constants, renaming, restructuring control flow, removing dead code, reorganising or deleting redundant tests.
- Extracting a helper whose behaviour appears nowhere else is new behaviour and needs a failing test first.
- The refactor is enforced at the green-to-red boundary: when the agent writes the next test, the validator may block if the previous green left a refactor that is unmistakable and clearly without downside.
  The bar is deliberately high, because forcing abstractions the agent can see and the validator can't risks needless indirection.

### 4.4 Judging principles worth copying

These are in the fixed `PROCESS_INSTRUCTIONS` text:

- Multi-step changes are legal: a phase may span several writes, such as adding an import first and the caller next.
- A transient file state is never a violation by itself, however broken it looks.
  Whether the file is consistent is checked when the tests next run, not by the validator.
- A previous block in the transcript is a past verdict, not a rule, so the validator must re-derive its judgement and never block just because an earlier attempt was blocked.
- The validator is not the final word: when the user tells the agent in the session to let the change through, the validator treats that as authoritative and passes.
- Block messages must name the violation and why it breaks TDD, and must not dictate edit order or demand other steps be bundled into the write.

### 4.5 Options

| Option | Default | Effect |
| --- | --- | --- |
| `instructions` | built-in rules | A string replaces the rules text. A function `(defaults) => string` extends it. Role, inputs and response format are not replaceable. |
| `maxEvents` | 10 | How many recent events the validator sees. Too high crowds the prompt and the model may lose the JSON format. |
| `maxContentChars` | 6000 | Per-event clip length. |
| `fastPath` | false | A write adding exactly one new test node in a recognised language passes without an AI call. |

The fast path is off by default because the green-to-red boundary is where the validator checks for a skipped refactor, and a deterministic pass on every new test would let the agent skip refactoring.
Recognised languages are TypeScript and JavaScript built in, and Python, C#, Ruby and PHP through optional `@ast-grep/lang-*` packages.
If the package is missing, that language silently falls through to the AI.

### 4.6 Scoping, cost and override

Every matching write that doesn't take the fast path makes one extra model call, so the rule is scoped with `files` globs, for example `['src/**', 'test/**', '!**/*.generated.ts']`.
Commands are never judged by `enforceTdd`.
The user override is conversational: the user says in the session to allow it, and the next attempt passes.
For permanent exceptions, use `instructions`.

### 4.7 Refactoring and standalone refactors

This is described from the rule text and was not run, so the actual verdicts are LLM judgements that may vary.

- Refactoring is a normal phase and needs no failing test, provided the relevant tests were passing before it began.
- The judge only sees the last `maxEvents` events, so a green test run has to be recent.
  For a standalone refactor, run the tests first, or the edit may be judged as a green-phase write and blocked.
- A change that mixes a refactor with new behaviour is blocked on the new-behaviour part.
  Splitting it into two changes avoids that.
- Deleting code, tests and helpers never needs a failing test.
- If a refactor is blocked, the user says so in the session ("this is a pure refactor, allow it") and the next attempt passes.
- The judge can't verify that behaviour is preserved.
  It reads the diff, and the next test run is what catches a mistake.
- Refactoring is also enforced: the next test can be blocked when the previous green left an obvious, downside-free refactor undone.
  `fastPath` skips that check.

## 5. The other rules and custom rules

| Rule | Kind | What it does |
| --- | --- | --- |
| `forbidCommandPattern({ match, reason })` | deterministic | Blocks a shell command matching a string or regex. |
| `forbidContentPattern({ match, reason })` | deterministic | Blocks a write whose content matches. |
| `requireCommand({ before, command, after?, reason? })` | deterministic | Gates a command on a prior command in history, for example lint must be the latest event before `git commit`. |
| `enforceFilenameCasing({ style })` | deterministic | Blocks a write whose filename doesn't match kebab, camel or snake case. |

A custom rule is any function of the rule shape.
A rule that needs judgement calls `ctx.agent.reason(prompt)`, and one that needs history calls `ctx.history()` or `ctx.rawHistory()`.

The `ai` key in the config replaces the validator, for example to use a different model or provider.

## 6. Setup and configuration

Claude Code, plugin route: `/plugin marketplace add nizos/probity`, then `/plugin install probity@probity`.
The plugin's `hooks/hooks.json` registers a `PreToolUse` hook with matcher `Bash|Write|Edit|NotebookEdit` running `npx @nizos/probity --agent claude-code`.

Manual route: the same hook entry in `.claude/settings.json` or `~/.claude/settings.json`.

A project also needs `npm install -D @nizos/probity` (or a global install for non-Node projects) and a `probity.config.ts`:

```ts
import { defineConfig, enforceTdd } from '@nizos/probity'

export default defineConfig({
  rules: [{ files: ['src/**', 'test/**'], rules: [enforceTdd()] }],
})
```

CLI flags: `--agent` (required), `--config <path>`, `--debug <path>` for a JSONL trace of every decision, rule timing and validator token usage.

## 7. Limits and failure modes

- The TDD decision is an LLM judgement, so it is non-deterministic and costs a model call per write.
  The fast path and `files` scoping are the only levers for cost.
- The rule can only see what is in the last 10 events.
  A failing test run that happened longer ago, or whose output was clipped, may not be recognised.
- The rule needs the test run to happen through a tool call in the same transcript, and it has no independent knowledge of test results.
  It trusts the output text the model reads.
- The hook docs say the transcript file is written asynchronously and may lag the live conversation.
  Probity doesn't document how it copes with that.
- A missing or broken config blocks everything, which is safe but disruptive.
- `NotebookEdit` is judged cell against whole file, a limitation the source comments admit.
- It enforces process, not design.
  The README says so explicitly.
- A `PreToolUse` deny makes the agent retry, so a stubborn or confused agent can loop.
  The conversational override is the only escape inside the tool.

## 8. Differences from tdd-guard

| | tdd-guard | Probity |
| --- | --- | --- |
| Test results | Needs a per-framework reporter that writes results to a data directory | Reads them from the agent's transcript |
| Setup | Plugin, reporter, CLI, env vars, data dir | Plugin (or hook entry), npm package, one config file |
| Agents | Claude Code | Claude Code, Codex, GitHub Copilot CLI and more |
| Scoping | Ignore patterns | `files` globs with negation, per rule block |
| Customisation | Custom instruction files | `instructions` string or function, custom rules in TypeScript |
| Other guardrails | TDD only | Command, content, filename and ordering rules |

The Probity README also claims better handling of refactors and multi-step edits, and safety with parallel sessions (each hook call reads its own session's transcript, and no shared data directory exists).

## 9. Fit with claude-workflow (facts and open questions)

This section records what is true of this repo today and where the two designs touch.
It does not decide anything.

### 9.1 What already lines up

- The plugin already ships `hooks/hooks.json`, so a `PreToolUse` entry uses a mechanism the repo already has (currently only a `SessionStart` banner).
- Hooks from plugins run inside subagents and their input carries `agent_id` and `agent_type`, per Claude Code's hooks documentation, so a hook can tell the implementer from other agents.
- The implementer is a single agent that writes code and unit tests together, which matches what Probity's rule assumes: one agent moving through red, green and refactor.
- The ATDD cycle has its own "red, green, refactor" steps, but hooks are not planned for it, so it only matters as something the hook must stay out of (see 9.2).
- Probity's `instructions` option is how this repo's own TDD wording could replace or extend the default text.

### 9.2 Tensions with the current design

- The implementer is told to leave Bash alone, and the test-lint stage runs the tests afterwards.
  Probity's red and green judgements depend on a test run appearing in the transcript.
  Only the acceptance-change path lets the implementer run tests today.
  Decided direction: the implementer should run the tests itself, as one developer with full context would, so this hand-off is removed before any TDD work starts.
  What test-lint keeps after that (linters, a final full run, the fix-and-retry loop in `workflows/autonomous-loop.js`) is still to be decided.
- In a one-shot build the implementer writes code and tests in one pass from a code design, so the order of writes inside that pass is not currently constrained anywhere.
- The implementer runs non-interactively inside a background workflow loop, so the conversational override ("the user says to allow it") has no user to give it.
  A block would have to end in a retry, a fail gate or an escalation.
- The same `workflow:implementer` agent runs in both the one-shot build and the ATDD cycle's green and refactor steps.
  A plugin-level `PreToolUse` hook would fire in both, so the hook needs a way to stay off during an ATDD cycle.
  The hook input carries `agent_type`, which is `workflow:implementer` in both, so it can't tell them apart.
  Something else has to, such as a flag the workflow sets or a separate agent definition for the unit-TDD case.
- Rules must be scoped so they don't fire on migrations and file moves the implementer does with `rm` and `mv`, or on files that aren't unit-tested code.
- The validator call adds a model call per write, and the implementer's model is configured per role in `config/default-models.json`.
  The validator's model is a separate choice.

### 9.3 Decisions and agreed directions so far

These came out of the discussion that produced this document.

1. Scope: hooks are for unit-test TDD on the implementer only, and the ATDD cycle will not use hooks.
2. The implementer runs tests itself, as one developer with full context would, so the hand-off to a separate test stage is removed.
   This is worth doing on its own, before any TDD work, and it is also a precondition for TDD enforcement because the failing run must be in the implementer's transcript.
3. Scoped test runs happen inside the implementer with output captured to a file.
   The full suite and linting are part of the implementer's job but delegated to the test-runner subagent, which reports back to the implementer.
4. The test-runner is report-only and writes its raw result to `test-lint.md`, which is the independent gate the reviewer reads.
   The implementer makes every fix, including lint, and re-runs its scoped tests afterwards.
5. Probity will not be combined with Jev.
   Building a replacement is being considered instead (see 9.5).

Files that change for 2 to 4, none of which have been edited yet:

- `agents/implementer.md`, whose "leave Bash alone" rule goes and which needs the `Agent` tool.
- `agents/test-runner.md`, which currently allows trivial lint fixes.
- `workflows/autonomous-loop.js`, whose test-lint stage and retry loop go away.
- `commands/build.md`, `commands/atdd-cycle.md` and the conventions reference, where they describe that stage.
- The `state.json` schema and the reviewer, if they assume a test-lint stage.

### 9.4 Open questions for the planning step

- For a hook firing inside a subagent, does `transcript_path` point to the parent session's transcript or to the subagent's own?
  The hooks page does not say, and this decides whether a Probity-style rule can see the implementer's own test runs.
  This is unverified and should be tested directly.
- Should the repo depend on Probity itself, vendor its rule prompt into an agent or skill, or write its own small hook?
  Depending on it brings an npm dependency and `probity.config.ts` into every consuming repo.
- How should the implementer run the tests (scoped to its change, how it captures long output), now that it will run them itself?
  The acceptance-change section of `agents/implementer.md` already describes this and is the natural starting point.
- Should a subagent run the tests for the implementer, or the implementer itself?
  Leaning: the implementer runs its scoped tests itself with output captured to a file, and the test-runner subagent takes the full suite and linters and reports back to the implementer.
  The full-suite and lint run becomes part of the implementer's job, so the separate test-lint stage and its retry loop in `workflows/autonomous-loop.js` go away.
  The test-runner should still write its raw result to `test-lint.md`, so the reviewer has a check the implementer can't influence.
  The test-runner becomes report-only, with no lint fixes of its own, so it makes no source writes and the TDD rule never sees it.
  The implementer makes every fix (including lint) and re-runs its scoped tests afterwards.
  This changes `agents/test-runner.md`, which currently allows trivial lint fixes.
  Reason: the red and green evidence (a failure on an assertion, not an import error) has to be in the transcript the TDD rule reads, and a subagent's raw output would not be in the implementer's transcript.
  The implementer has no `Agent` tool today, so delegating to the test-runner needs that added, and whether the hook reads the subagent's or the parent's transcript is still unverified.
- What should happen on a block in a non-interactive run: the implementer retries, or the gate fails with a `return-to`?
- Is the refactor enforcement wanted for the one-shot build?
  Probity blocks the next test when the previous green left an obvious refactor, and the one-shot implementer has no separate refactor step.
- How does the hook stay off during an ATDD cycle, given both flows use the same implementer agent?

### 9.5 Option: a custom replacement

Building a replacement instead of using Probity is the third option, next to depending on it or copying its prompt.
Nothing is decided.

What Probity does that a replacement should keep:

- A `PreToolUse` hook that fails closed on every error.
- Silent exit 0 on allow, so the user's permission prompts are never overridden.
- Edits turned into full post-edit content, with a block if the substitution can't be computed.
- Evidence read from the transcript instead of per-framework reporters.
- Block messages that name the violation and don't dictate the next edit.
- A debug trace of every decision, its timing and token use.

What Jev could change (from its [Wikipedia article](https://en.wikipedia.org/wiki/Jev_(AI_model)), so the speed and cost figures are the vendor's own claims):

- Jev is a proprietary classifier from TypeSafe AI, in limited early access since 2026-09-15 and available only through an API.
  It returns a probability distribution and a confidence per multiple-choice question, and generates no text.
- Latency is claimed at 70 to 500 ms, with a 64k-token input limit, and it is a third-party service, so code and transcripts would leave the machine.
- It can't write the reason an agent needs, but with fixed questions each one can map to a templated message, for example "no failing test observed: add one focused test and run it".
  That could remove the LLM judge altogether.
- Questions that map to the TDD checks: which phase the write is, whether a failing test was observed for the right reason, whether the write exceeds the minimum, and whether a refactor was left undone.
- Calibrated probabilities allow thresholds, so the hook only blocks when confident.
  That limits the cost of wrong blocks, which make the agent retry and can loop.
- A deterministic layer could parse the transcript for the last test command and its result first, and pass that as structured input.
  Probity leaves all of that to the LLM.
- A labelled set of real transcripts (pass or violation) is needed to evaluate any judge, and it also shows which checks are hard.

### 9.6 Suggested first steps

1. Run the `transcript_path` experiment, which has not been run.
   Register a throwaway `PreToolUse` hook outside this repo that logs each payload, run a subagent that makes one Bash call, and check whether `transcript_path` contains the subagent's own tool calls.
   Also check how much the transcript lags the live session, because the hooks docs say it is written asynchronously.
2. Remove the test hand-off (9.3, items 2 to 4) as a change of its own.
3. Choose between depending on Probity, copying its prompt, and building a replacement, based on the experiment.
4. Start collecting labelled transcripts from real implementer runs.

## Sources

- [nizos/probity README](https://github.com/nizos/probity)
- [docs/rules.md](https://github.com/nizos/probity/blob/main/docs/rules.md)
- [docs/configuration.md](https://github.com/nizos/probity/blob/main/docs/configuration.md)
- [docs/setup.md](https://github.com/nizos/probity/blob/main/docs/setup.md)
- [docs/migrating-from-tdd-guard.md](https://github.com/nizos/probity/blob/main/docs/migrating-from-tdd-guard.md)
- [docs/adr/](https://github.com/nizos/probity/tree/main/docs/adr)
- [src/rules/enforce-tdd.ts](https://github.com/nizos/probity/blob/main/src/rules/enforce-tdd.ts)
- [nizos/tdd-guard](https://github.com/nizos/tdd-guard)
- [Claude Code hooks reference](https://code.claude.com/docs/en/hooks)
