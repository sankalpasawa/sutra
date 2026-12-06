/** Wire fixtures for the Library tests: the shapes `GET /api/vault/library` (sutra_app/orchestrator/vault/library.py `_item`, `library_page`),
 *  `GET /api/catalog`, `GET /api/departments`, `GET /api/packs` and `GET /api/departments/{id}/rules` answer. Test-only. */

export interface WireCounts {
  base: number
  starter: number
  agent: number
  hidden_mock: number
  unverified: number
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

export function wireArtifact(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `j2-run${n}/landing-page`,
    run: `j2-run${n}`,
    type: 'landing-page',
    label: `Artifact ${n}`,
    tag: 'PAGE',
    business: `Business ${n}`,
    business_type: 'B2C',
    date: '2026-11-30',
    status: 'done',
    checks: {},
    file: 'index.html',
    files: ['index.html'],
    listing: { folder: 'site', files: [{ path: 'index.html', bytes: 10 }] },
    is_program: false,
    ...over,
  }
}

export const DEPARTMENTS = [
  { id: 'web', name: 'Web' },
  { id: 'web-design', name: 'Web design' },
]

export const SHARED_STATUS = { connected: false, repo: '', counts: {}, items: [] }

export const PACKS = [
  {
    id: 'money-movement',
    name: 'Money movement',
    use_case: 'Teams that move money.',
    fits: 'Payments.',
    lines: [{ function: 'audit', tag: 'always', text: 'Record every transfer with who approved it.' }],
  },
]

export function teamRules(rules: { tag: string; text: string }[], pack: string | null = null): Record<string, unknown> {
  return {
    dept_id: 'web',
    rules,
    pack: pack ? PACKS.find((p) => p.id === pack) : null,
    declined: [],
    rev: 'rev-1',
    max_rules: 20,
    max_chars: 300,
  }
}
