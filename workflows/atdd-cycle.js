export const meta = {
  name: 'workflow-atdd-cycle',
  description: 'One step of the red → green → refactor cycle for an acceptance change: green (confirm red, then implement until the scenarios pass) or refactor (clean up with every scenario still passing). Never commits; /workflow:build checks and commits.',
  phases: [
    { title: 'Red', detail: 'run the scenarios and confirm they fail for the right reason' },
    { title: 'Green', detail: 'implementer builds plumbing then behaviour until the scenarios pass' },
    { title: 'Refactor', detail: 'implementer cleans up; every scenario of the change and the scoped tests stay green' },
  ],
}

// ---------- args (from /workflow:build, which has filesystem access) ----------
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (_e) { A = {} } }
A = A || {}

const STEP = A.step                                   // 'green' | 'refactor'
const TITLE = A.title || 'change'
const FEATURE_DIR = A.featureDir
const PHASE_DIR = A.phaseDir
const WORKDIR = A.workdir || '.'
const APP_DIR = A.appDir || '.'
const TEST_CMD = A.testCmd || null
const IS_PEEL = A.isPeel === true || (TEST_CMD || '').startsWith('peel')
const SCENARIOS = Array.isArray(A.scenarios) ? A.scenarios : []         // the test ids this step is about
const ALL_SCENARIOS = Array.isArray(A.allScenarios) ? A.allScenarios : SCENARIOS  // every test id in the change
const PROTECTED = Array.isArray(A.protectedPaths) ? A.protectedPaths : []         // pathspecs the AI must not edit
const REFACTOR_PLAN = A.refactorPlan || null          // approved plan (propose mode); null = implementer chooses (auto)
const MAX_GREEN = 4
const MAX_REFACTOR_FIX = 2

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
    changed: { type: 'boolean', description: 'refactor only: false if nothing was worth cleaning up and no file changed' },
    returnTo: { type: 'string', description: 'when gate=fail: "scenario" if the test case looks wrong or needs a change a person must make, else the stage to fix it' },
    reason: { type: 'string' },
  },
}
const RED_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['ran', 'outcome', 'summary'],
  properties: {
    ran: { type: 'boolean', description: 'true ONLY if the scenarios actually executed — judge by OUTPUT, not exit code' },
    outcome: {
      type: 'string', enum: ['passed', 'failed-expected', 'failed-other'],
      description: 'passed: every scenario already passes. failed-expected: each failing scenario fails on a domain-language word that raises NotImplementedError (or the suite\'s equivalent) or on an assertion about missing behaviour. failed-other: anything else, such as a collection or import error, a broken fixture, or a word that does not exist at all.',
    },
    summary: { type: 'string' },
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
        properties: { target: { type: 'string' }, test: { type: 'string' }, error: { type: 'string' } },
      },
    },
  },
}

// ---------- shared prompt context ----------
const list = (ids) => ids.map((id) => `  - ${id}`).join('\n')
const CTX = `Workflow change "${TITLE}" — an ACCEPTANCE change: the human-written acceptance tests are the spec of record.
Spec:        ${PHASE_DIR}/spec.md  (Why + the Scenarios list pointing at the test cases)
Epic arch:   ${FEATURE_DIR}/architecture.md  (epic mode only; may be absent)
Change docs: ${PHASE_DIR}/  (spec.md, references.md, implementation.md, and an optional architecture.md / code-design.md)
Working dir: ${WORKDIR}  — run ALL shell/test commands here.
Protected paths (never edit, create, move or delete anything matching them): ${PROTECTED.length ? PROTECTED.join(', ') : '(none found — still never edit a test case file)'}
Read your role's agent instructions; read only what you need. Your final structured output is your gate.`

const PEEL_NOTE = IS_PEEL ? `
PEEL: first run after a Docker (re)start builds the container (minutes) — not a failure, wait. peel can exit 0 even
when it never ran (Docker down / expired AWS session) — judge by OUTPUT and set ran=false in that case.
Look through the available skills for the repo's peel and acceptance-test skills; they say how to run one acceptance test by its id.` : ''

const RUNNER = IS_PEEL ? 'This repo uses peel.' : `The test runner is \`${TEST_CMD}\`.`

const runScenarios = (ids, label, phaseName) => agent(
  `${CTX}\n${RUNNER} Run ONLY these acceptance scenarios, by their test ids, and nothing else:\n${list(ids)}\n` +
  `Do not write test-lint.md and fix nothing. Classify the outcome per the schema.${PEEL_NOTE}`,
  { agentType: 'workflow:test-runner', ...opt('run'), phase: phaseName, label, schema: RED_SCHEMA })

const runChecks = (ids, label, phaseName) => agent(
  `${CTX}\n${RUNNER} Run these acceptance scenarios by their test ids:\n${list(ids)}\n` +
  `and, for the files changed in \`git -C ${WORKDIR} status\` / \`git -C ${WORKDIR} diff HEAD\`, the scoped unit tests and linters ` +
  `(scope to \`${APP_DIR}\` with peel's \`--arg\`, per your instructions). Write ${PHASE_DIR}/test-lint.md. ` +
  `Report every real failure precisely (target + test + error).${PEEL_NOTE}`,
  { agentType: 'workflow:test-runner', ...opt('run'), phase: phaseName, label, schema: TEST_SCHEMA })

const result = { step: STEP, scenarios: SCENARIOS, green: false, changed: true, stop: null, escalation: null, gates: {} }
const escalate = (returnTo, reason) => { result.escalation = { returnTo, reason } }

// ============ GREEN ============
if (STEP === 'green') {
  phase('Red')
  const red = await runScenarios(SCENARIOS, `red:${TITLE}`, 'Red')
  result.gates.red = red
  if (!red || !red.ran) {
    escalate('test-lint', (red && red.summary) || 'the scenarios could not run (environment/infra issue)')
  } else if (red.outcome === 'passed') {
    result.stop = 'already-green'
    log('The scenarios already pass before anything was built — a test that never failed proves nothing. Stopping.')
  } else if (red.outcome === 'failed-other') {
    result.stop = 'wrong-failure'
    log(`The scenarios fail for a reason other than a missing word or behaviour: ${red.summary}`)
  }

  if (!result.stop && !result.escalation) {
    phase('Green')
    let failures = null
    for (let i = 1; i <= MAX_GREEN; i++) {
      const fix = failures
        ? `\nThe last run still failed. Carry on from where you are; these are the failures:\n${JSON.stringify(failures, null, 2)}`
        : `\nThe red run says: ${red.summary}`
      const impl = await agent(
        `${CTX}\nMake these scenarios pass, working outside in per your instructions for an acceptance change:\n${list(SCENARIOS)}${fix}`,
        { agentType: 'workflow:implementer', ...opt('code'), phase: 'Green', label: `green #${i}:${TITLE}`, schema: GATE_SCHEMA })
      result.gates[`green${i}`] = impl
      if (impl && impl.gate === 'fail') { escalate(impl.returnTo || 'scenario', impl.reason || impl.summary); break }
      const t = await runChecks(SCENARIOS, `check #${i}:${TITLE}`, 'Green')
      result.gates[`check${i}`] = t
      if (!t || !t.ran) { escalate('test-lint', (t && t.summary) || 'tests could not run (environment/infra issue)'); break }
      if (t.passed) { result.green = true; log(`Green on attempt ${i}.`); break }
      failures = t.failures
      if (i === MAX_GREEN) escalate('build', `still failing after ${MAX_GREEN} attempts: ${(t.failures || []).map((f) => f.test).join('; ') || t.summary}`)
    }
  }
}

// ============ REFACTOR ============
if (STEP === 'refactor') {
  phase('Refactor')
  const what = REFACTOR_PLAN
    ? `Apply this clean-up, which the user approved, and nothing else:\n${REFACTOR_PLAN}`
    : `Choose the clean-up yourself from what the last green step built (\`git -C ${WORKDIR} show HEAD\`), per your instructions for a refactor. If nothing is worth cleaning up, change nothing and return changed=false.`
  const impl = await agent(`${CTX}\nREFACTOR step for this change. ${what}`,
    { agentType: 'workflow:implementer', ...opt('code'), phase: 'Refactor', label: `refactor:${TITLE}`, schema: GATE_SCHEMA })
  result.gates.refactor = impl
  if (impl && impl.gate === 'fail') {
    escalate(impl.returnTo || 'scenario', impl.reason || impl.summary)
  } else if (impl && impl.changed === false) {
    result.changed = false
    result.green = true
    log('Nothing worth cleaning up — no change.')
  } else {
    for (let i = 1; i <= MAX_REFACTOR_FIX + 1; i++) {
      const t = await runChecks(ALL_SCENARIOS, `check #${i}:${TITLE}`, 'Refactor')
      result.gates[`check${i}`] = t
      if (!t || !t.ran) { escalate('test-lint', (t && t.summary) || 'tests could not run (environment/infra issue)'); break }
      if (t.passed) { result.green = true; break }
      if (i > MAX_REFACTOR_FIX) { escalate('build', `the refactor broke tests and ${MAX_REFACTOR_FIX} fixes didn't restore them: ${t.summary}`); break }
      await agent(`${CTX}\nYour refactor broke these. Restore them without changing behaviour or any protected path:\n${JSON.stringify(t.failures, null, 2)}`,
        { agentType: 'workflow:implementer', ...opt('code'), phase: 'Refactor', label: `refactor-fix #${i}:${TITLE}`, schema: GATE_SCHEMA })
    }
  }
}

if (STEP !== 'green' && STEP !== 'refactor') escalate('build', `unknown step "${STEP}"`)
if (result.escalation) log(`ESCALATION → ${result.escalation.returnTo}: ${result.escalation.reason}`)
return result
