/** Wire fixtures for the Library tests: the shapes `GET /api/vault/library` (sutra_app/orchestrator/vault/library.py `_item`, `library_page`),
 *  `GET /api/vault/skill`, `GET /api/results`, `GET /api/shared-library` and `GET /api/departments` answer. Test-only. */

export interface WireCounts {
  base: number
  starter: number
  agent: number
  hidden_mock: number
  unverified: number
  /** Of the skills, how many stand where. */
  proven?: number
  provisional?: number
  dropped?: number
  /** D805: every template counted once (an older server sends none). */
  all?: number
}

export const COUNTS: WireCounts = { base: 9, starter: 81, agent: 0, hidden_mock: 26, unverified: 0 }

export function wireTemplate(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    path: `library/prd/specs/spec-${n}/v1.md`,
    title: `Template ${n}`,
    name: `v1`,
    kind: 'template',
    origin: 'starter',
    made_by: null,
    mtime: 1,
    artifact: 'prd',
    type_label: 'PRD',
    section: 'specs',
    version: 1,
    template_kind: 'specialised',
    business: null,
    fields: null,
    extends: null,
    reused: 0,
    ...over,
  }
}

export const templateRows = (from: number, count: number): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, i) => wireTemplate(from + i))

export function wireRule(n: number, tag = 'always'): Record<string, unknown> {
  return { function: n % 2 ? 'audit' : 'identity', tag, text: `Rule number ${n}` }
}

export function wireSkill(n: number, ruleCount: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const rules = Array.from({ length: Math.min(ruleCount, 12) }, (_, i) => wireRule(i + 1, ['always', 'ask', 'never'][i % 3]))
  return {
    path: `library/skills/skill-${n}.md`,
    title: `Skill ${n}`,
    name: `skill-${n}`,
    kind: 'skill',
    origin: 'agent',
    made_by: { run: `j2-2026-skill-${n}` },
    mtime: 1,
    reused: 0,
    rules,
    rule_count: ruleCount,
    functions: ['audit', 'identity'],
    ...over,
  }
}

export function libraryPage(
  kind: 'template' | 'skill',
  items: unknown[],
  total: number,
  offset: number,
  limit: number,
  counts: Partial<WireCounts> = {},
): Record<string, unknown> {
  return { kind, items, total, offset, limit, counts: { ...COUNTS, ...counts } }
}

/** A workflow skill, as `_item` sends one that has a record of builds. */
export const wireTrial = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> =>
  wireSkill(n, 0, { path: `library/workflow-skills/read-a-list-${n}.md`, title: `read-a-list-${n}`, functions: [], description: `Reads list ${n}`, status: 'provisional', used: 3, passed: 2, ready: false, waiting: 'It needs 1 more build before it can be tested.', from: 'written', need: 'Read a list', version: 2, last_used: 1_700_000_000, ...over })

const by = { run: 'j2-made', team: 'web', workflow: 'W-2', workflow_name: 'Read the list' }
/** One skill whole, as `GET /api/vault/skill` answers (skill-detail/1). */
export const wireSkillDetail = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema: 'skill-detail/1',
  ...wireTrial(1),
  versions: [
    { version: 2, at: '2026-12-02T10:00:00', path: 'library/workflow-skills/read-a-list-1.md', from: 'rewrite', made_by: by },
    { version: 1, at: '2026-12-01T10:00:00', path: 'library/workflow-skills/read-a-list-1/v1.md', from: 'written', made_by: by },
  ],
  uses: [
    { ...by, at: '2026-12-02T11:00:00', version: 2, passed: true, attempts: 1, notes: [] },
    { run: 'j2-gone', team: null, workflow: 'W-3.1', workflow_name: null, at: '2026-12-02T12:00:00', version: 2, passed: false, attempts: 3, notes: ['two columns were swapped'] },
  ],
  use_total: 2,
  ...over,
})

/** One row of `GET /api/results`. */
export const wireResult = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  team: 'web',
  team_name: 'Web',
  task: `tsk_${n}`,
  run: `j2-run${n}`,
  status: 'done',
  ended_at: '2026-11-30T10:00:00Z',
  title: `Result ${n}`,
  file_count: 2,
  parts: [{ type: 'report', label: 'Report', is_program: false, file_count: 2, files: [{ path: `out/report-${n}.md`, bytes: 10 }, { path: `out/numbers-${n}.json`, bytes: 20 }] }],
  checks: { workflows: { passed: 3, of: 3 }, asked: { passed: 4, of: 5 } },
  ...over,
})
export const resultRows = (from: number, count: number): Record<string, unknown>[] => Array.from({ length: count }, (_, i) => wireResult(from + i))

export const DEPARTMENTS = [
  { id: 'web', name: 'Web' },
  { id: 'web-design', name: 'Web design' },
]

export const SHARED_STATUS = { connected: false, repo: '', counts: {}, items: [] }
/** A shared library that was looked at a moment ago, so nothing looks again by itself. */
export const sharedOn = (over: Record<string, unknown> = {}): Record<string, unknown> => {
  const now = new Date().toISOString()
  return { connected: true, repo: 'github.com/example/library', last_synced: now, last_ok: now, commit: 'c1', error: '', counts: { taken: 1, shared: 0, refused: 0 }, items: [{ kind: 'template', key: 'goal/work/letter/v2', name: 'Letter', version: 2, author: 'mina', state: 'taken' }], ...over }
}

/** D805: one template whole, as `GET /api/vault/template` answers (template-detail/1). Made up: no business, run or file here is real. */
export function wireTemplateDetail(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 'template-detail/1',
    name: 'Test Pulse · Research R-1',
    family: 'library/goal/work/test-pulse-r1',
    artifact: 'goal',
    type_label: 'Goal',
    kind: 'specialised',
    origin: 'agent',
    version: 3,
    latest: 3,
    business: 'Test Pulse',
    description: 'A made-up digest of who wrote in.',
    built_on: { id: 'goal/work@generic/1', name: 'Goal/1 · Work', entry: 'GOAL generic template' },
    maker: { run: 'j2-20261213-090000-made', workflow: 'W-6', date: '2026-12-13 09:00:00', team: 'web' },
    summary: { fields: 3, rules: 2, uses: 1, runs: 1, last_used: '2026-12-01' },
    fields: [
      { name: 'rows', type: 'list[Row]', required: true, description: 'one row a sender', depth: 0 },
      { name: 'sender', type: 'string', required: true, description: 'who sent it', depth: 1 },
      { name: 'kind', type: 'string', required: false, description: 'what it is', allowed: ['note', 'bill'], depth: 1 },
    ],
    rules: [
      { text: 'the output says what it is for', type: 'not_empty', fields: ['purpose'], from: 'generic' },
      { text: 'rows are given', type: 'not_empty', fields: ['rows'], from: 'this template' },
    ],
    versions: [
      { version: 3, origin: 'agent', created: '2026-12-13T09:00:00', made_by: { run: 'j2-20261213-090000-made', workflow: 'W-6' }, changes: { fields_added: ['sender_count', 'thread_count'], fields_removed: [], rules_added: [], rules_removed: [] } },
      { version: 2, origin: 'agent', created: '2026-12-12T09:00:00', made_by: { run: 'j2-20261212-090000-made' }, changes: { fields_added: [], fields_removed: [], rules_added: ['rows are given'], rules_removed: [] } },
      { version: 1, origin: 'agent', created: '2026-12-11T09:00:00', made_by: null, changes: null },
    ],
    uses: [
      {
        run: 'j2-20261201-100000-1',
        team: 'web',
        date: '2026-12-01T10:05:00',
        workflow: 'W-6',
        workflow_name: 'Read the test mail',
        action: 'reused',
        reason: 'no new fields or rules: the made-up extend adds nothing',
        version: 3,
        too_few_facts: { facts: 2, least: 3 },
        outputs: [
          { name: 'digest.py', exists: true },
          { name: 'gone.md', exists: false },
        ],
        checks: 'passed',
      },
    ],
    uses_total: 1,
    same_name: [],
    ...over,
  }
}
