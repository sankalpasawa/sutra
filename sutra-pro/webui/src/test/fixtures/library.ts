/** GET /api/vault/library, GET /api/catalog and GET /api/departments/{id}/rules as the server answers them, for the tests of the Library.
 *  Test-only: never import this from production source. Shapes follow sutra_app/orchestrator/vault/library.py (`_item`, `library_page`),
 *  engine/views.py (`catalog`) and standing_rules.py (TeamRulesOut). */

export interface WireCounts {
  base: number
  starter: number
  agent: number
  hidden_mock: number
  unverified: number
}

export const COUNTS: WireCounts = { base: 9, starter: 81, agent: 0, hidden_mock: 26, unverified: 0 }

/** The `n`-th template of a page; `origin` decides who made it. */
export function templateWire(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const origin = (over.origin as string | undefined) ?? 'starter'
  return {
    path: `library/prd/components/t${n}/v1.md`,
    title: `Template ${n}`,
    name: `v1`,
    kind: 'template',
    origin,
    made_by: origin === 'agent' ? { run: `j2-20261107-0322${String(n).padStart(2, '0')}-632e`, workflow: 'plan', date: '2026-11-07' } : null,
    mtime: 1,
    artifact: 'prd',
    type_label: 'Website product requirements',
    section: 'components',
    version: 1,
    template_kind: origin === 'base' ? 'generic' : 'specialised',
    business: null,
    ...over,
  }
}

export function templatePage(items: Record<string, unknown>[], total: number, offset: number, limit: number, counts: Partial<WireCounts> = {}) {
  return { kind: 'template', items, total, offset, limit, counts: { ...COUNTS, ...counts } }
}

/** `count` templates numbered from `first`. */
export const templates = (first: number, count: number, over: Record<string, unknown> = {}): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, i) => templateWire(first + i, over))

export function skillWire(n: number, ruleCount: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const tags = ['always', 'ask', 'never']
  const sent = Math.min(ruleCount, 12)
  return {
    path: `library/skills/s${n}.md`,
    title: `Skill ${n}`,
    name: `s${n}`,
    kind: 'skill',
    origin: 'agent',
    made_by: { run: `j2-20261107-032237-632e` },
    mtime: 1,
    rules: Array.from({ length: sent }, (_, i) => ({ function: i % 2 ? 'audit' : 'identity', tag: tags[i % 3], text: `Rule ${i + 1} of skill ${n}` })),
    rule_count: ruleCount,
    functions: ['audit', 'identity'],
    ...over,
  }
}

export const skillPage = (items: Record<string, unknown>[], total = items.length, offset = 0, limit = 12, counts: Partial<WireCounts> = {}) => ({
  kind: 'skill',
  items,
  total,
  offset,
  limit,
  counts: { base: 0, starter: 0, agent: items.length, hidden_mock: 0, unverified: 0, ...counts },
})

/** A finished artifact of GET /api/catalog. */
export function artifactWire(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `j2-run${n}/landing-page`,
    run: `j2-run${n}`,
    type: 'landing-page',
    label: `Landing page ${n}`,
    tag: 'PAGE',
    business: `Business ${n}`,
    business_type: 'B2C',
    date: `2026-11-${String((n % 28) + 1).padStart(2, '0')}`,
    status: 'done',
    file: 'site/',
    files: ['index.html'],
    listing: { folder: 'site', files: [{ path: 'index.html', bytes: 10 }] },
    form: 'page',
    is_program: false,
    ...over,
  }
}

export const catalogOf = (artifacts: Record<string, unknown>[]) => ({ schema: 'library/1', artifacts, library_artifacts: [] })

export const RULES_FIXTURE = {
  dept_id: 'web',
  rules: [
    { tag: 'always', text: 'Keep the brand voice: plain, warm, no hype.' },
    { tag: 'ask', text: 'Ask me before emailing a client.' },
    { tag: 'never', text: 'Never publish without a human review.' },
  ],
  pack: { id: 'money-movement', name: 'Money movement', use_case: 'Teams that move money.', fits: 'Payments.', lines: [{ function: 'audit', tag: 'always', text: 'Record every transfer with who approved it.' }, { function: 'identity', tag: 'never', text: 'Pay an unknown account.' }] },
  declined: [],
  rev: 'rev1',
  max_rules: 20,
  max_chars: 300,
}

export const PACKS_FIXTURE = [
  { id: 'money-movement', name: 'Money movement', use_case: 'Teams that move money.', fits: 'Payments.', lines: RULES_FIXTURE.pack.lines },
  { id: 'product-build', name: 'Product build', use_case: 'Teams that ship software.', fits: 'Engineering.', lines: [{ function: 'adaptation', tag: 'ask', text: 'Ask before changing a public API.' }] },
]
