# Test-runner detection (workflow-conventions reference)

Read this when your stage detects a repo's test command, which today is `/workflow:build` and `/workflow:review-pr`.

Check in this order, and set `testCmd` to a concrete command:
- `peel.yml` present: `testCmd: "peel test"` and `isPeel: true`.
  This only confirms peel as the runner.
  The test-runner agent picks the targets per change and scopes them with the change's `appDir` as `--arg`, because detection can't see which languages a change touches.
- A `Makefile` with a `test` target: `make test`.
- `pyproject.toml` or `pytest.ini`: `pytest`.
- A `package.json` test script: `npm test`.
- Nothing found: `/workflow:build` asks the user, and `/workflow:review-pr` skips the tests.

A null `testCmd` means no tests run at all, in the build or in test-lint, so pass it only when the user agreed to go without tests.
