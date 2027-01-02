export const meta = {
  name: 'workflow-autonomous-loop',
  description: 'Autonomous tail of the dev workflow for one change: implement (code + tests, run until green) → final test/lint check → review (commits) → draft PR (with its own QA section). File-based handoff; loops on failure; escalates the unresolvable.',
  phases: [
    { title: 'Build', detail: 'implementer writes the code and its tests from the code design, and runs them until green' },
    { title: 'Test', detail: 'final independent scoped test+lint; one fix round, then escalate' },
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
// An atdd-cycle change arrives here only to ship: its cycles already built and committed it.
const IS_ACCEPTANCE = A.flow === 'atdd-cycle'
const ALL_SCENARIOS = Array.isArray(A.allScenarios) ? A.allScenarios : []
const PROTECTED = Array.isArray(A.protectedPaths) ? A.protectedPaths : []
// With TDD on, /workflow:build has marked the session so the hook judges this loop's agents' edits.
const TDD = A.tdd === true && !IS_ACCEPTANCE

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
        required: ['target', 'test', 'kind', 'error'],
        properties: {
          target: { type: 'string' }, test: { type: 'string' }, error: { type: 'string' },
          kind: { type: 'string', enum: ['assertion', 'error'], description: 'assertion: a test ran and an assertion failed; error: import, syntax, fixture or signature error, or a lint finding' },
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
// Only this change's facts go here. Each agent's own file holds its rules (committing, scoping, migrations, peel).
const RUNNER = !TEST_CMD ? 'none' : IS_PEEL ? 'peel (the repo uses peel)' : TEST_CMD
const SPEC_LINE = IS_ACCEPTANCE
  ? `Spec:        the acceptance tests listed in ${PHASE_DIR}/spec.md's Scenarios. This is an ACCEPTANCE change, already built and committed scenario by scenario; it may have no code-design.md.
Scenarios:   ${ALL_SCENARIOS.join(', ') || '(see spec.md)'}
Protected:   ${PROTECTED.length ? PROTECTED.join(', ') : '(none found)'} (the human-written test cases; don't edit, create, move or delete anything matching them)`
  : `Spec:        ${PHASE_DIR}/spec.md, with ${PHASE_DIR}/code-design.md`
const CTX = `Workflow change "${TITLE}" (scope: ${SCOPE}).
${SPEC_LINE}
Change docs: ${PHASE_DIR}/  (epic architecture, if any: ${FEATURE_DIR}/architecture.md)
Working dir: ${WORKDIR}  (run all shell, git, test and gh commands here)
Base:        ${BASE_REF}
SCOPE:       ${APP_DIR}
Test runner: ${RUNNER}
Write your output file in ${PHASE_DIR}/ and return its GATE as your structured output.`

// ---------- result accumulator ----------
const result = {
  scope: SCOPE, committed: false, prUrl: null, testsVerified: false,
  escalation: null, openFindings: [], stageGates: {}, skipped: [],
}
const escalate = (returnTo, reason) => { result.escalation = { returnTo, reason }; }
// The implementer's rules live in skills, so the prompt names the ones this mode needs.
const IMPL_SKILLS = TDD
  ? `Skills:      workflow:implementing, workflow:running-tests, workflow:unit-tdd
TDD:         on. A hook judges your edits, so work the Tests section one behaviour at a time, red, green and refactor. No human is watching: when the judge blocks an edit and you can't see how to comply, stop and gate fail with return-to: tdd and the block reason verbatim.`
  : 'Skills:      workflow:implementing, workflow:running-tests'
const implement = (task, phaseName, label) => agent(`${CTX}\n${IMPL_SKILLS}\n${task}`,
  { agentType: 'workflow:implementer', ...opt('code'), phase: phaseName, label: `${label}:${SCOPE}`, schema: GATE_SCHEMA })

// The implementer runs its own tests until green, so this is the independent check the reviewer reads.
// A failure here means the implementer's own runs missed something: it gets one fix round, then the loop escalates.
const MAX_TEST = 2
const SCENARIO_RUN = IS_ACCEPTANCE ? ', including every acceptance scenario of this change by its test id,' : ''
async function testUntilGreen(phaseName) {
  let t = null
  for (let i = 1; i <= MAX_TEST; i++) {
    t = await agent(`${CTX}\nRun the tests and linters for this change${SCENARIO_RUN} and write ${PHASE_DIR}/test-lint.md.`,
      { agentType: 'workflow:test-runner', ...opt('run'), phase: phaseName, label: `test #${i}:${SCOPE}`, schema: TEST_SCHEMA })
    if (!t || !t.ran) {
      const reason = (t && t.summary) || 'the test runner could not execute (environment problem)'
      log(`Tests could not run, escalating: ${reason}`)
      escalate('test-lint', reason)
      return t
    }
    if (t.passed) { log(`Tests green on attempt ${i}.`); return t }
    if (i === MAX_TEST) {
      escalate('build', `tests still failing after ${MAX_TEST} attempts: ${(t.failures || []).map((f) => f.test).join('; ') || t.summary}`)
      return t
    }
    await implement(`The final test run failed although your own runs were green. Fix the code or the test, whichever is wrong, and run the tests again as usual.\n${JSON.stringify(t.failures, null, 2)}`, phaseName, `fix #${i}`)
  }
  return t
}

// ============ BUILD (implementer: code + tests) ============
if (todo('build') && !result.escalation) {
  phase('Build')
  const impl = await implement('Implement this change from its code design: the application code and the tests its Tests section lists, running the tests and linters until they pass.', 'Build', 'build')
  result.stageGates.build = impl
  if (impl && impl.gate === 'fail') { escalate(impl.returnTo || 'code-design', impl.reason || 'the implementer reported the design is not implementable'); }
}

// ============ TEST + LINT ============
if (todo('test-lint') && !result.escalation) {
  if (!TEST_CMD) {
    log('Tests SKIPPED, because no testCmd was provided.')
    result.skipped.push('test-lint')
  } else {
    phase('Test')
    const t = await testUntilGreen('Test')
    result.testsVerified = !!(t && t.ran && t.passed)
    result.stageGates['test-lint'] = t
    if (t && !t.ran) result.skipped.push('test-lint')
  }
}

// ============ REVIEW (commits when clean; fix, re-test and re-review, bounded) ============
let review = null
if (todo('review') && !result.escalation) {
  phase('Review')
  const MAX_REVIEW = 2
  let fixed = null
  for (let i = 1; i <= MAX_REVIEW; i++) {
    const again = fixed ? `\nThis is a re-review: these critical findings were fixed since the last one, so confirm each is resolved and look for anything the fixes broke.\n${JSON.stringify(fixed, null, 2)}` : ''
    const already = IS_ACCEPTANCE ? '\nThe cycles already committed their work, so commit only what is still uncommitted, and set committed=true if nothing is.' : ''
    review = await agent(`${CTX}\nReview this change and write ${PHASE_DIR}/review.md; commit it if it's clean.${already}${again}`,
      { agentType: 'workflow:reviewer', ...opt('review'), phase: 'Review', label: `review #${i}:${SCOPE}`, schema: REVIEW_SCHEMA })
    result.openFindings = (review && review.findings) || []
    if (review && review.committed) result.committed = true
    if (review && review.escalate) { escalate('code-design', review.summary || 'the review needs a design decision'); break }
    const criticals = result.openFindings.filter((f) => f.severity === 'critical')
    if (!criticals.length) { log(`Review #${i}: clean.`); break }
    if (i === MAX_REVIEW) { escalate('build', `unresolved critical findings: ${criticals.map((c) => c.title).join('; ')}`); break }
    log(`Review #${i}: ${criticals.length} critical, fixing.`)
    await implement(`Fix these critical review findings, keeping the fix minimal, and run the tests and linters again as usual.\n${JSON.stringify(criticals, null, 2)}`, 'Review', `review-fix #${i}`)
    if (TEST_CMD && result.testsVerified) {
      await testUntilGreen('Review')
      if (result.escalation) break
    }
    fixed = criticals
  }
  result.stageGates.review = review
}

// Open the PR only on committed, review-clean code (or when review passed in an earlier run).
const reviewPassed = !result.escalation && (todo('review') ? !!(review && review.clean && review.committed) : true)
if (todo('review') && review && review.clean && !review.committed) {
  log('Review clean but nothing was committed, so the PR is held. Investigate before shipping.')
}

// ============ PR (draft, authors its own QA section) ============
if (todo('pr') && reviewPassed) {
  phase('PR')
  const commitNote = result.committed ? '' : '\nNothing is committed yet because the review stage was skipped, so commit the change first.'
  const pr = await agent(`${CTX}\nOpen the draft PR for this change. This stage writes no file: return opened, committed and url as your structured output.${commitNote}`,
    { agentType: 'workflow:pr-author', ...opt('pr'), phase: 'PR', label: `pr:${SCOPE}`, schema: PR_SCHEMA })
  if (pr && pr.committed) result.committed = true
  if (pr && pr.opened) { result.prUrl = pr.url || null; log(`Draft PR: ${pr.url || '(opened)'}`) }
  result.stageGates.pr = pr
}

if (!result.escalation && !result.committed && !result.prUrl) {
  log('Light build complete: the changes are in the working tree, uncommitted, because no review or PR ran.')
}
if (result.escalation) log(`ESCALATION → ${result.escalation.returnTo}: ${result.escalation.reason}`)
return result
