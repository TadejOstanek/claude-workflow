export const meta = {
  name: 'workflow-autonomous-loop',
  description: 'Autonomous tail of the dev workflow for one change: implement (code + tests) → test/lint → review (commits) → draft PR (with its own QA section). File-based handoff; loops on failure; escalates the unresolvable.',
  phases: [
    { title: 'Build', detail: 'implementer writes the code and its tests from the code design' },
    { title: 'Test', detail: 'scoped test+lint; reconcile → re-run, bounded' },
    { title: 'Review', detail: 'review of the diff; commits on pass; fix loop, bounded' },
    { title: 'PR', detail: 'draft pull request, including its own manual QA section' },
  ],
}

// ---------- args (from /workflow:build, which has filesystem access) ----------
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (_e) { A = {} } }
A = A || {}

const TITLE = A.title || A.scope || 'change'
const SCOPE = A.scope || TITLE
const FEATURE_DIR = A.featureDir   // .workflow/<feature>/   (epic architecture.md lives here in epic mode)
const PHASE_DIR = A.phaseDir       // .workflow/<feature>/<NN>-slug/  (this phase's stage files: spec.md, code-design.md, ...)
const WORKDIR = A.workdir || '.'   // absolute repo root — ALL git/test/gh commands run here
const BASE_REF = A.baseRef || 'main'
const APP_DIR = A.appDir || '.'
const TEST_CMD = A.testCmd || null
const IS_PEEL = A.isPeel === true || (TEST_CMD || '').startsWith('peel')
// An acceptance change arrives here only for /workflow:build finish: its cycles already built and committed it.
const IS_ACCEPTANCE = A.specKind === 'acceptance'
const ALL_SCENARIOS = Array.isArray(A.allScenarios) ? A.allScenarios : []
const PROTECTED = Array.isArray(A.protectedPaths) ? A.protectedPaths : []

// Stages still to do (command computed this from state.json + on-disk GATEs). Empty/absent → run all.
const PENDING = Array.isArray(A.pendingStages) ? A.pendingStages : null
const todo = (name) => !PENDING || PENDING.includes(name)

// Model + effort per role, resolved by /workflow:build from config/default-models.json (see reference/models.md)
// and passed in as args.models.
const M = A.models || {}
const opt = (role) => {
  const cfg = M[role] || {}
  return { ...(cfg.model ? { model: cfg.model } : {}), ...(cfg.effort ? { effort: cfg.effort } : {}) }
}

// ---------- schemas ----------
const GATE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['gate', 'summary'],
  properties: {
    gate: { type: 'string', enum: ['pass', 'fail'] },
    summary: { type: 'string' },
    returnTo: { type: 'string', description: 'stage to fix it, when gate=fail' },
    reason: { type: 'string' },
    escalate: { type: 'boolean', description: 'true if a human must decide (design/architecture problem)' },
  },
}
const TEST_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['ran', 'passed', 'summary', 'failures'],
  properties: {
    ran: { type: 'boolean', description: 'true ONLY if tools actually executed — judge by OUTPUT, not exit code' },
    passed: { type: 'boolean' },
    summary: { type: 'string' },
    failures: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['target', 'test', 'error'],
        properties: {
          target: { type: 'string' }, test: { type: 'string' }, error: { type: 'string' },
        },
      },
    },
  },
}
const REVIEW_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['clean', 'committed', 'summary', 'findings'],
  properties: {
    clean: { type: 'boolean', description: 'true if NO critical findings remain' },
    committed: { type: 'boolean', description: 'true if you committed the code' },
    escalate: { type: 'boolean', description: 'true if the fix is a design decision a human must make' },
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['severity', 'file', 'title', 'detail'],
        properties: {
          severity: { type: 'string', enum: ['critical', 'major', 'minor', 'nit'] },
          file: { type: 'string' }, title: { type: 'string' }, detail: { type: 'string' },
        },
      },
    },
  },
}
const PR_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['opened', 'summary'],
  properties: { opened: { type: 'boolean' }, committed: { type: 'boolean', description: 'true if you committed the change here (e.g. review was skipped)' }, url: { type: 'string' }, summary: { type: 'string' } },
}

// ---------- shared prompt context ----------
const SPEC_LINE = IS_ACCEPTANCE
  ? `Spec:        the human-written acceptance tests listed in ${PHASE_DIR}/spec.md's Scenarios — the spec of record. This is an ACCEPTANCE change, built and committed scenario by scenario; it may have no code-design.md.
Scenarios:   ${ALL_SCENARIOS.join(', ') || '(see spec.md)'}
Protected paths (never edit, create, move or delete anything matching them): ${PROTECTED.length ? PROTECTED.join(', ') : '(none found — still never edit a test case file)'}`
  : `Spec:        ${PHASE_DIR}/spec.md  (Why + checkbox Acceptance Criteria — the contract this change must satisfy)`
const CTX = `Workflow change "${TITLE}" (scope: ${SCOPE}).
Epic arch:   ${FEATURE_DIR}/architecture.md  (epic mode only; may be absent)
${SPEC_LINE}
Change docs: ${PHASE_DIR}/  (this change's spec.md + code-design.md + an optional architecture.md)
Working dir: ${WORKDIR}  — run ALL shell/git/test/gh commands here (use \`git -C ${WORKDIR}\` or cd first).
Read your role's agent instructions; read only what you need. Write your output file in ${PHASE_DIR}/ and end it
with a \`## GATE\`. Your final structured output IS that gate.`

const PEEL_NOTE = IS_PEEL ? `
PEEL: first run after a Docker (re)start builds the container (minutes) — not a failure, wait. peel can exit 0 even
when it never ran (Docker down / expired AWS session) — judge by OUTPUT and set ran=false in that case.` : ''

// Test scoping for peel: `--arg` applies to EVERY -t in the invocation, and CI runs the full suite, so scope to the app.
const PEEL_SCOPE = IS_PEEL && APP_DIR !== '.' ? `
SCOPE: this change lives in \`${APP_DIR}\`. Add \`--arg ${APP_DIR}\` to the \`peel test\` invocation — never run a bare unscoped \`peel test\`. \`--arg\` is passed to ALL the -t targets at once, so a target that can't take that path (e.g. a JS tool for another tree) goes in a second invocation without \`--arg\`. If the diff clearly touches code outside \`${APP_DIR}\`, say so in your summary and widen the scope deliberately. State the exact command(s) you ran.` : ''

const MIGRATE_NOTE = IS_PEEL
  ? `\nMIGRATIONS: you own them, schema and data. Generate schema migrations through peel (\`peel makemigrations app=<app>\` — follow the repo's peel skill), never bare \`manage.py\` on the host. Write data migrations by hand. App: \`${APP_DIR}\`.`
  : `\nMIGRATIONS: you own them, schema and data. Generate schema migrations with the repo's own \`makemigrations\` (plain \`manage.py\` or its documented wrapper). Write data migrations by hand. App: \`${APP_DIR}\`.`

// ---------- result accumulator ----------
const result = {
  scope: SCOPE, committed: false, prUrl: null, testsVerified: false,
  escalation: null, openFindings: [], stageGates: {}, skipped: [],
}
const escalate = (returnTo, reason) => { result.escalation = { returnTo, reason }; }

// ============ BUILD (implementer: code + tests) ============
if (todo('build') && !result.escalation) {
  phase('Build')
  log(`${TITLE}: implementing code + tests`)
  const impl = await agent(`${CTX}\nImplement this phase from ${PHASE_DIR}/code-design.md: the application code and the tests its Tests section lists.${MIGRATE_NOTE}`,
    { agentType: 'workflow:implementer', ...opt('code'), phase: 'Build', label: `build:${SCOPE}`, schema: GATE_SCHEMA })
  result.stageGates.build = impl
  if (impl && impl.gate === 'fail') { escalate(impl.returnTo || 'code-design', impl.reason || 'implementer reported the design is not implementable'); }
}

// ============ TEST + LINT (bounded reconcile) ============
let test = null
if (todo('test-lint') && !result.escalation) {
  if (!TEST_CMD) {
    log('Tests SKIPPED — no testCmd was provided to the loop.')
    result.skipped.push('test-lint')
  } else {
    phase('Test')
    const RUN_INSTR = IS_PEEL
      ? 'This repo uses peel. Decide which peel targets apply to this change (test framework + linters for the changed languages only) and run them together in ONE `peel test -t ...` invocation — never call peel once per tool.'
      : `Run \`${TEST_CMD}\` (plus this repo's linters)`
    const SCENARIO_RUN = IS_ACCEPTANCE ? ' Include every acceptance scenario of this change, by its test id.' : ''
    const RUN = `${CTX}\n${RUN_INSTR} for this change${SCENARIO_RUN} and write ${PHASE_DIR}/test-lint.md.${PEEL_NOTE}${PEEL_SCOPE}\nReport every real failure precisely (target + test + error).`
    const MAX = 2
    for (let i = 1; i <= MAX; i++) {
      test = await agent(RUN, { agentType: 'workflow:test-runner', ...opt('run'), phase: 'Test', label: `test #${i}:${SCOPE}`, schema: TEST_SCHEMA })
      if (!test || !test.ran) {
        const reason = (test && test.summary) || 'test runner could not execute (environment/infra issue)'
        log(`Tests could not run — escalating instead of continuing unverified: ${reason}`)
        escalate('test-lint', reason)
        result.skipped.push('test-lint')
        break
      }
      if (test.passed) { log(`Tests green on attempt ${i}.`); break }
      log(`Test attempt ${i} failed: ${test.summary}`)
      if (i === MAX) {
        log(`Test attempt ${i}: tests still failing after max attempts.`)
        escalate('build', `unresolved test failures after ${MAX} attempts: ${(test.failures || []).map((f) => f.test).join('; ') || test.summary}`)
        break
      }
      // reconcile: the implementer decides whether the code or the test is wrong, then the harness re-runs tests.
      await agent(`${CTX}\nThe tests failed. Fix ONLY what's needed, faithful to ${PHASE_DIR}/code-design.md: the code if it's wrong, the test if the test is wrong. Then stop; the harness re-runs tests.\nFailures:\n${JSON.stringify(test.failures, null, 2)}`,
        { agentType: 'workflow:implementer', ...opt('code'), phase: 'Test', label: `fix #${i}:${SCOPE}`, schema: GATE_SCHEMA })
    }
    result.testsVerified = !!(test && test.ran && test.passed)
    result.stageGates['test-lint'] = test
  }
}

// ============ REVIEW (commits on pass; bounded fix loop) ============
let review = null
if (todo('review') && !result.escalation) {
  phase('Review')
  const JUDGE = IS_ACCEPTANCE
    ? '(2) every scenario in spec.md is checked and passes, and everything the change does maps to a scenario or to a unit test when no user can reach it. Look through the available skills for any about reviewing acceptance tests, and apply them to the test cases, domain language, drivers and stubs.'
    : '(2) every spec.md + code-design acceptance criterion met.'
  const ALREADY = IS_ACCEPTANCE ? ' The cycles already committed their work, so commit only what is still uncommitted, and if nothing is, set committed=true.' : ''
  const RUN = `${CTX}\nStrict senior review. Inspect \`git -C ${WORKDIR} diff ${BASE_REF} -- ${APP_DIR}\` plus new untracked files. Judge: (1) no regressions/bugs, ${JUDGE}${ALREADY} Write ${PHASE_DIR}/review.md. If clean, COMMIT the change (stage only this change's files — the code/test/doc files, including any ADR noted in code-design.md/architecture.md — never \`.workflow/\`, never unrelated edits). If a fix is a design decision, set escalate=true.`
  // After a fix round, re-check ONLY the fixed findings instead of a full re-review — the first pass already
  // derived the acceptance-criteria coverage map, and the harness already re-runs tests below.
  const verifyRun = (crits) => `${CTX}\nFocused re-check, not a full review: a fix was applied for the CRITICAL findings below. Re-inspect only the touched files/lines in \`git -C ${WORKDIR} diff ${BASE_REF} -- ${APP_DIR}\` to confirm each is actually resolved and the fix didn't introduce an obvious new critical nearby. Do not re-derive the full acceptance-criteria coverage map — the first pass already did that. Write ${PHASE_DIR}/review.md. If resolved, COMMIT the change (stage only this change's files — the code/test/doc files, including any ADR noted in code-design.md/architecture.md — never \`.workflow/\`, never unrelated edits). If a fix is a design decision, set escalate=true.\nFindings to verify:\n${JSON.stringify(crits, null, 2)}`
  const MAX = 2
  let prevCriticals = null
  for (let i = 1; i <= MAX; i++) {
    const prompt = prevCriticals ? verifyRun(prevCriticals) : RUN
    review = await agent(prompt, { agentType: 'workflow:reviewer', ...opt('review'), phase: 'Review', label: `review #${i}:${SCOPE}`, schema: REVIEW_SCHEMA })
    result.openFindings = (review && review.findings) || []
    if (review && review.committed) result.committed = true
    const criticals = ((review && review.findings) || []).filter((f) => f.severity === 'critical')
    if (review && review.escalate) { escalate('code-design', review.summary || 'review needs a design decision'); break }
    if (!criticals.length) { log(`Review #${i}: clean.`); break }
    if (i === MAX) { log(`Review #${i}: ${criticals.length} critical finding(s) remain after max attempts.`); escalate('build', `unresolved critical findings: ${criticals.map((c) => c.title).join('; ')}`); break }
    log(`Review #${i}: ${criticals.length} critical — applying fixes.`)
    await agent(`${CTX}\nApply fixes for these CRITICAL findings, minimal and faithful to ${PHASE_DIR}/code-design.md. Then stop.\n${JSON.stringify(criticals, null, 2)}`,
      { agentType: 'workflow:implementer', ...opt('code'), phase: 'Review', label: `review-fix #${i}:${SCOPE}`, schema: GATE_SCHEMA })
    if (TEST_CMD && result.testsVerified) {
      const RERUN_INSTR = IS_PEEL
        ? 'This repo uses peel. Re-determine which peel targets apply (same scoping as before) and re-run them together in ONE `peel test -t ...` invocation'
        : `Re-run \`${TEST_CMD}\``
      const t = await agent(`${CTX}\n${RERUN_INSTR} after the fix; write ${PHASE_DIR}/test-lint.md.${PEEL_NOTE}${PEEL_SCOPE}`,
        { agentType: 'workflow:test-runner', ...opt('run'), phase: 'Review', label: `re-test #${i}:${SCOPE}`, schema: TEST_SCHEMA })
      if (t && t.ran && !t.passed) {
        await agent(`${CTX}\nThe tests failed after the review fix. Fix the code or the test, whichever is wrong.\n${JSON.stringify(t.failures, null, 2)}`,
          { agentType: 'workflow:implementer', ...opt('code'), phase: 'Review', label: `re-fix #${i}`, schema: GATE_SCHEMA })
      } else if (t && !t.ran) {
        const reason = t.summary || 'test runner could not execute during the post-review re-test (environment/infra issue)'
        log(`Re-test could not run — escalating: ${reason}`)
        escalate('test-lint', reason)
        break
      }
    }
    prevCriticals = criticals
  }
  result.stageGates.review = review
}

// Don't ship the PR unless the change is review-clean AND committed (or review already passed in a prior run),
// and we're not escalating. clean-but-not-committed must NOT proceed to a PR on uncommitted code.
const reviewPassed = !result.escalation && (todo('review')
  ? !!(review && review.clean && review.committed)
  : true)
if (todo('review') && review && review.clean && !review.committed) {
  log('Review clean but commit did NOT happen — holding the PR. Investigate before shipping.')
}

// ============ PR (draft, authors its own QA section) ============
if (todo('pr') && reviewPassed && !result.escalation) {
  phase('PR')
  const COMMIT_NOTE = result.committed
    ? `First ensure every file of this change is committed — if any change files are still uncommitted, commit them now (scoped to this change's code/test/doc files; never \`.workflow/\`, never unrelated edits). Then `
    : `Nothing has been committed yet (the review stage was skipped). FIRST commit this change yourself — stage only this change's code/test/doc files (never \`.workflow/\`, never \`git add -A\`, never unrelated edits) and commit with a concise why-focused message (no Claude attribution). Then `
  const pr = await agent(`${CTX}\n(Override: the PR stage writes NO file — return opened+committed+url as your structured output.)\n${COMMIT_NOTE}push the branch and open a DRAFT PR against main using the repo's pull_request_template.md. Why-first description; changes in plain English (no file paths); decide and write your own manual-QA section per your instructions.`,
    { agentType: 'workflow:pr-author', ...opt('pr'), phase: 'PR', label: `pr:${SCOPE}`, schema: PR_SCHEMA })
  if (pr && pr.committed) result.committed = true
  if (pr && pr.opened) { result.prUrl = pr.url || null; log(`Draft PR: ${pr.url || '(opened)'}`) }
  result.stageGates.pr = pr
}

if (!result.escalation && !result.committed && !result.prUrl) {
  log('Light build complete — changes are in the working tree, uncommitted (no review or PR ran). Review and commit when ready.')
}
if (result.escalation) log(`ESCALATION → ${result.escalation.returnTo}: ${result.escalation.reason}`)
return result
