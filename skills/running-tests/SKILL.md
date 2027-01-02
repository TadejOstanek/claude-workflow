---
name: running-tests
description: How the workflow runs tests — which to run directly and which to delegate to the test-runner, how to capture long output so nothing is cut off, and what to do when the tests can't run. Loaded by the implementer, the test-runner, and the main session when it implements a step inline.
---

# Running tests

The test runner in your prompt is the one to use, and when it says `none`, run no tests and say so in `implementation.md`.
Look through the available skills for the repo's own test-running skill, and follow it over anything here.

## Direct or delegated
- Run focused tests yourself as you work: one test, one file or one scenario, whatever shows you the failure you need.
- Before you gate `pass`, spawn `workflow:test-runner` with the Agent tool to run the scoped tests and linters for the files you changed.
  Tell it to fix nothing and write no `test-lint.md`, because that file is the final independent check's.
  Fix whatever it reports, lint included, re-run your focused tests, and ask it again, until it's green.
- If the tests can't run because of an environment problem, such as expired credentials or Docker being down, don't route around it.
  Gate `fail` with `return-to: test-lint` and the concrete error.

## Capturing output
Test output regularly exceeds the Bash tool's output buffer and gets silently truncated, so always tee it to a temp file with a done-sentinel:
```bash
OUTFILE=$(mktemp /tmp/test-run.XXXXXX)
echo "OUTFILE=$OUTFILE"
<test command> 2>&1 | tee "$OUTFILE"; echo "TEST_DONE=$?" | tee -a "$OUTFILE"
```
If the command takes longer than about 2 minutes (for example `peel test` with a Docker build), run it with `run_in_background: true` and then poll for the sentinel, not for the line count:
```bash
until grep -q "^TEST_DONE=" "$OUTFILE" 2>/dev/null; do sleep 10; done
```
Read the file only after `TEST_DONE=` appears, because that guarantees the full output is present.
Line-count polling fires too early (after the Docker image build, before any tests run) and produces partial reads that look like truncation.
Then use the Read tool on that path, with `limit` and `offset` to navigate a large file:
- Start from the end (for example `offset: <total_lines - 200>`) to see the per-tool summary table.
- For each failed tool, search backwards for its error block with a targeted offset, and keep reading until you have the specific errors, because failure output can be thousands of lines.
