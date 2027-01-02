export const meta = {
  name: 'pr-review',
  description: 'Standalone adversarial PR review over the dimensions the user chose, each optionally reviewing against the repo\'s own guides → parallel finders → per-finding adversarial verify (drop REFUTED) → dedup + rank. Reviews an arbitrary GitHub PR from an isolated worktree; never edits or commits.',
  phases: [
    { title: 'Finders', detail: 'one finder per chosen dimension over the PR diff, plus the spec audit when chosen'},
    { title: 'Verify', detail: 'one adversarial verifier per finding — CONFIRMED / PLAUSIBLE / REFUTED; drop REFUTED'},
    { title: 'Synthesis', detail: 'dedup near-duplicates across dimensions + overall summary'},
  ],
}

// ---------- args (from /workflow:review-pr, which has filesystem + gh access) ----------
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (_e) { A = {} } }
A = A || {}

const PR = A.prNumber
const TITLE = A.title || `PR #${PR}`
const URL = A.url || ''
const WORKDIR = A.workdir || '.'          // the PR checkout (a git worktree) — run all git/read/test here
const BASE_REF = A.baseRef || 'main'      // the PR's actual base branch — never assume main
const HEAD_SHA = A.headSha || 'HEAD'
const REPO = A.repo || ''                 // owner/repo of the base
const SPEC_DOCS = Array.isArray(A.specDocs) ? A.specDocs : []
const PR_BODY = (A.prBody || '').trim()
const USER_SPEC = (A.userSpec || '').trim()
const STORIES = Array.isArray(A.storySpecs) ? A.storySpecs.filter((x) => x && x.text) : []   // tracker stories linked from the PR: {id, url, text}
const HAS_SPEC = (SPEC_DOCS.length > 0 || !!PR_BODY || !!USER_SPEC || STORIES.length > 0) && A.runSpec !== false   // runSpec:false = the user deselected it
const TEST_CMD = A.testCmd || null        // best-effort; the finders may run it, never required

// Agents inherit the calling session's model; args.model (from --model) explicitly overrides it for all of them.
const MODEL = A.model ? { model: A.model } : {}

const SEV_RANK = { critical: 0, major: 1, minor: 2, nit: 3 }

// The generic dimensions: any of them can carry repo guides. Any other dimension exists only because the repo has a guide for it,
// so its findings must cite a rule.
const BASELINE = ['correctness', 'conventions', 'testing', 'security']
const slug = (s) => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// ---------- schemas ----------
const FINDING_ITEM = {
  type: 'object', additionalProperties: false,
  required: ['severity', 'file', 'title', 'detail'],
  properties: {
    severity: { type: 'string', enum: ['critical', 'major', 'minor', 'nit'] },
    file: { type: 'string' },
    line: { type: 'integer', description: 'start line of the finding in the file at PR head' },
    endLine: { type: 'integer', description: 'end line (same as line for a single-line finding)' },
    title: { type: 'string' },
    detail: { type: 'string', description: 'the concrete failure: input/state → wrong outcome' },
    criterion: { type: 'string', description: 'spec dimension only: the discrete claim this maps to' },
    rule: { type: 'string', description: 'guide dimensions: the guide path and the rule it states that the change breaks' },
  },
}
const FINDER_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['dimension', 'summary', 'findings'],
  properties: {
    dimension: { type: 'string' },
    summary: { type: 'string' },
    findings: { type: 'array', items: FINDING_ITEM },
  },
}
const VERDICT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['verdict', 'rationale'],
  properties: {
    verdict: { type: 'string', enum: ['CONFIRMED', 'PLAUSIBLE', 'REFUTED'] },
    rationale: { type: 'string' },
    adjustedSeverity: { type: 'string', enum: ['critical', 'major', 'minor', 'nit'] },
  },
}
const SYNTH_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['summary', 'keepIds'],
  properties: {
    summary: { type: 'string', description: '2-3 sentence overview of the review' },
    keepIds: { type: 'array', items: { type: 'string' }, description: 'ids of findings to keep after dropping near-duplicates' },
  },
}

// ---------- shared prompt context ----------
const CTX = `Reviewing GitHub PR #${PR} — "${TITLE}"${URL ? ` (${URL})` : ''}.
The PR is checked out at ${WORKDIR}; run all git/read/test commands there.
Its changeset: \`git -C ${WORKDIR} diff ${BASE_REF}...HEAD\` (base "${BASE_REF}").
${TEST_CMD ? `Optionally run the tests with \`${TEST_CMD}\` from ${WORKDIR}; deps may be missing, so treat a non-run as a skip, not a failure.` : 'No test command was detected, so don\'t run tests.'}`

// ============ PLAN (chosen by the user in /workflow:review-pr after routing; the script just validates it) ============
const seenDims = new Set()
const plan = []
for (const p of (Array.isArray(A.plan) ? A.plan : [])) {
  const key = slug(p && p.dimension)
  if (!key || key === 'spec' || seenDims.has(key)) continue
  seenDims.add(key)
  const guides = Array.isArray(p.guides) ? [...new Set(p.guides.filter(Boolean))] : []
  if (!BASELINE.includes(key) && !guides.length) continue          // a topic dimension with no guide has no reason to exist
  plan.push({ dimension: key, guides, why: p.why || '' })
}
// A guide belongs to one dimension only; the first one to claim it keeps it, so two finders never review against the same text.
const claimed = new Set()
for (const p of plan) { p.guides = p.guides.filter((g) => !claimed.has(g) && claimed.add(g)) }
for (let i = plan.length - 1; i >= 0; i--) { if (!BASELINE.includes(plan[i].dimension) && !plan[i].guides.length) plan.splice(i, 1) }
const SKIPPED_GUIDES = Array.isArray(A.skippedGuides) ? A.skippedGuides : []
if (!plan.length && !HAS_SPEC) {
  return { pr: PR, url: URL, plan: [], clean: true, summary: 'No dimensions were chosen, so nothing was reviewed.', findings: [], candidateCount: 0 }
}

// ============ FINDERS (parallel) ============
phase('Finders')
log(`Reviewing PR #${PR}: ${HAS_SPEC ? 'spec dimension + ' : 'no spec material, '}${plan.length} dimension(s): ${plan.map((p) => p.dimension + (p.guides.length ? `[${p.guides.length} guide(s)]` : '')).join(', ')}`)

const guideBlock = (p) => {
  if (!p.guides.length) return ''
  const list = p.guides.map((g) => `- ${g}`).join('\n')
  const how = BASELINE.includes(p.dimension)
    ? 'Also apply these guides: set `rule` on every finding that comes from one.'
    : 'Review the changed lines against these guides. Set `rule` on every finding to the guide path and the rule it breaks; a finding you cannot tie to a rule is dropped.'
  return `\nRepo review guides for this dimension. Read each in full from ${WORKDIR}, and read any file a guide points to:\n${list}\n${how}`
}

const finderThunks = []
if (HAS_SPEC) {
  const docsLine = SPEC_DOCS.length ? `Spec doc(s) to read: ${SPEC_DOCS.join(', ')}` : 'No spec docs were changed by this PR.'
  const bodyBlock = PR_BODY ? `\nPR description:\n${PR_BODY}` : ''
  const storyBlock = STORIES.map((x) => `\nStory ${x.id || ''} ${x.url || ''} (linked from the PR):\n${x.text}`).join('')
  const userBlock = USER_SPEC ? `\nUser-provided spec/acceptance criteria (from the story):\n${USER_SPEC}` : ''
  finderThunks.push(async () => {
    const r = await agent(
      `${CTX}\nAudit spec-satisfaction (your "Audit spec-satisfaction" role). ${docsLine}${bodyBlock}${storyBlock}${userBlock}\nTag each finding's \`criterion\`.`,
      { agentType: 'workflow:pr-reviewer', ...MODEL, phase: 'Finders', label: 'spec', schema: FINDER_SCHEMA })
    return r && { ...r, dimension: 'spec' }
  })
}
for (const p of plan) {
  finderThunks.push(async () => {
    const r = await agent(
      `${CTX}\nFind issues in the "${p.dimension}" dimension only.${guideBlock(p)}`,
      { agentType: 'workflow:pr-reviewer', ...MODEL, phase: 'Finders', label: `find:${p.dimension}`, schema: FINDER_SCHEMA })
    // The script owns the dimension key; a guide-only dimension keeps only findings that cite a rule.
    return r && { ...r, dimension: p.dimension, findings: (r.findings || []).filter((f) => BASELINE.includes(p.dimension) || f.rule) }
  })
}

const finderResults = (await parallel(finderThunks)).filter(Boolean)

// Flatten into a single list with stable ids the script owns (never trust the model to echo them).
let n = 0
const findings = []
for (const r of finderResults) {
  for (const f of (r.findings || [])) {
    findings.push({ ...f, dimension: r.dimension, id: `F${++n}` })
  }
}
log(`Finders surfaced ${findings.length} candidate finding(s).`)

// ============ VERIFY (parallel — one refutation-seeking verifier per finding) ============
let survivors = []
if (findings.length) {
  phase('Verify')
  const verdicts = await parallel(findings.map((f) => () => agent(
    `${CTX}\nVerify this finding.${f.rule ? ` It cites a repo guide rule: read that guide in ${WORKDIR} and REFUTE the finding if the guide doesn't state that rule or the rule doesn't apply to the changed lines.` : ''}\nFinding (${f.dimension}, severity ${f.severity}):\n${JSON.stringify({ file: f.file, line: f.line, title: f.title, detail: f.detail, criterion: f.criterion, rule: f.rule }, null, 2)}`,
    { agentType: 'workflow:pr-reviewer', ...MODEL, phase: 'Verify', label: `verify:${f.id}`, schema: VERDICT_SCHEMA })))

  // parallel() preserves order → zip verdicts back onto findings.
  findings.forEach((f, i) => {
    const v = verdicts[i]
    if (!v || v.verdict === 'REFUTED') return                 // drop refuted (and dead verifiers)
    let severity = v.adjustedSeverity || f.severity
    // PLAUSIBLE can never block a merge: demote critical → major, tag as possible.
    const possible = v.verdict === 'PLAUSIBLE'
    if (possible && severity === 'critical') severity = 'major'
    survivors.push({ ...f, severity, possible, verifyNote: v.rationale })
  })
  log(`${survivors.length} finding(s) survived verification (${findings.length - survivors.length} refuted).`)
}

// ============ SYNTHESIS (dedup near-duplicates + overall summary) ============
let summary = survivors.length ? '' : 'No issues survived verification.'
let kept = survivors
if (survivors.length > 1) {
  phase('Synthesis')
  const synth = await agent(
    `${CTX}\nSynthesize this PR review. Drop only near-duplicates (the same underlying issue from more than one dimension) by omitting their ids from keepIds, and keep everything else. Write a 2-3 sentence overall \`summary\`.\nFindings:\n${JSON.stringify(survivors.map((f) => ({ id: f.id, dimension: f.dimension, severity: f.severity, file: f.file, title: f.title })), null, 2)}`,
    { agentType: 'workflow:pr-reviewer', ...MODEL, phase: 'Synthesis', label: `synth:pr-${PR}`, schema: SYNTH_SCHEMA })
  if (synth) {
    summary = synth.summary || summary
    const keep = new Set(synth.keepIds || survivors.map((f) => f.id))
    kept = survivors.filter((f) => keep.has(f.id))
  }
}

// Rank mechanically (never trust the model to sort) and compute clean from the final list.
kept.sort((a, b) => (SEV_RANK[a.severity] - SEV_RANK[b.severity]))
const clean = !kept.some((f) => f.severity === 'critical' && !f.possible)

return {
  pr: PR, url: URL, baseRef: BASE_REF, headSha: HEAD_SHA, repo: REPO,
  specAudited: HAS_SPEC,
  specSources: { docs: SPEC_DOCS.length, prDescription: !!PR_BODY, stories: STORIES.length, userProvided: !!USER_SPEC },
  testsAvailable: !!TEST_CMD,
  plan: plan.map((p) => ({ dimension: p.dimension, guides: p.guides, why: p.why })),
  skippedGuides: SKIPPED_GUIDES,
  clean, summary,
  candidateCount: findings.length,
  findings: kept.map((f) => ({
    severity: f.severity, dimension: f.dimension, file: f.file, line: f.line, endLine: f.endLine,
    title: f.title, detail: f.detail, criterion: f.criterion, rule: f.rule, possible: !!f.possible,
  })),
}
