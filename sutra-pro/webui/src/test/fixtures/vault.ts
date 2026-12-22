/** Vault wire fixtures (shapes of sutra_app/orchestrator/vault/tree.py and service.py), test-only. */

export const row = (path: string, title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  path,
  title,
  label: title,
  name: path.split('/').pop()?.replace(/\.md$/, '') ?? path,
  mtime: 1,
  missing: false,
  kind: 'note',
  ...extra,
})

/** Two departments. `web` has runs r1 (report.md, plan.md) and r2 (other.md); `ops` has run o1 (ops.md). */
export const TREE = {
  departments: [
    {
      ref: 'web',
      name: 'Web',
      count: 3,
      runs: [
        {
          id: 'r1',
          title: 'Build it',
          status: 'done',
          task_id: 't1',
          mtime: 1,
          count: 2,
          docs: [row('departments/web/runs/r1/report.md', 'J2 run report'), row('departments/web/runs/r1/plan.md', 'The plan')],
        },
        { id: 'r2', title: 'Second run', status: 'done', task_id: 't2', mtime: 1, count: 1, docs: [row('departments/web/runs/r2/other.md', 'Other note')] },
      ],
    },
    {
      ref: 'ops',
      name: 'Ops',
      count: 1,
      runs: [{ id: 'o1', title: 'Ops run', status: 'done', task_id: 't3', mtime: 1, count: 1, docs: [row('departments/ops/runs/o1/ops.md', 'Ops note')] }],
    },
  ],
  unfiled: [{ ...row('departments/web/loose.md', 'A loose file'), department: 'web' }],
  library: {
    templates: [row('library/prd/generic.md', 'PRD generic template', { kind: 'template' })],
    skills: [],
  },
  notes: [row('notes/mine.md', 'My own note', { kind: 'note' })],
  transcripts: [{ run: 'r1', dept: 'web', title: 'Build it', count: 1, docs: [row('transcripts/web/r1/chat.md', 'Chat log', { kind: 'transcript' })] }],
  doc_rows: 9,
  truncated: false,
  generated_at: '2026-01-01T00:00:00Z',
}

/** A tree with one run of `n` documents (to exercise the 50-row page). */
export function bigTree(n: number): typeof TREE {
  const docs = Array.from({ length: n }, (_, i) => row(`departments/web/runs/r1/doc-${String(i + 1).padStart(3, '0')}.md`, `Doc ${i + 1}`))
  return {
    ...TREE,
    departments: [{ ref: 'web', name: 'Web', count: n, runs: [{ id: 'r1', title: 'Build it', status: 'done', task_id: 't1', mtime: 1, count: n, docs }] }],
    unfiled: [],
    library: { templates: [], skills: [] },
    notes: [],
    transcripts: [],
    doc_rows: n,
  } as unknown as typeof TREE
}

export const REPORT_PATH = 'departments/web/runs/r1/report.md'

/** GET /api/vault/doc?path=<REPORT_PATH>: object filing, an H1 equal to the title, a lede, a table, a list and a wikilink. */
export const REPORT_DOC = {
  path: REPORT_PATH,
  title: 'J2 run report',
  kind: 'note',
  filing: {
    department: { ref: 'web', name: 'Web Design' },
    run: { id: 'r1', title: 'Take the decisions for me', status: 'done', task_id: 't1' },
    agent: { name: 'identity', agents: ['identity'] },
  },
  frontmatter: { kind: 'note', title: 'J2 run report' },
  meta: { mtime: 1, bytes: 10, words: 5 },
  content: [
    '# J2 run report',
    '',
    'Brief: Can you build a pilates studio site?',
    '',
    '**Outcome:** Paused',
    '',
    '| Agent | Turns | Redirects |',
    '| --- | --- | --- |',
    '| identity | 4 | 0 |',
    '| audit | 2 | 1 |',
    '',
    '- first item',
    '- see [[Other note]] and #pilates',
  ].join('\n'),
  truncated: false,
  linked_from: [{ path: 'departments/web/runs/r1/plan.md', title: 'The plan', label: 'The plan' }],
}

export const REPORT_LINKS = {
  path: REPORT_PATH,
  title: 'J2 run report',
  outgoing: [
    { target: 'departments/web/runs/r2/other.md', type: 'note', title: 'Other note', kind: 'wikilink', relation: 'links_to', resolved: true },
    { target: 'ref:run:web/r1', type: 'run', title: 'Build it', kind: 'typed', relation: 'part_of', resolved: true },
    { target: 'nowhere.md', type: 'note', title: 'nowhere', kind: 'wikilink', relation: 'links_to', resolved: false },
  ],
  backlinks: [{ source: 'departments/web/runs/r1/plan.md', title: 'The plan', kind: 'wikilink', relation: 'links_to', dept: 'web', run: 'r1', quote: 'see the report' }],
  run: null,
  counts: { outgoing: 3, backlinks: 1 },
  truncated: false,
}

export const REPORT_GRAPH = {
  scope: 'local',
  center: REPORT_PATH,
  depth: 1,
  nodes: [
    { id: REPORT_PATH, label: 'J2 run report', type: 'note', kind: 'note', group: 'web', color: 0 },
    { id: 'departments/web/runs/r2/other.md', label: 'Other note', type: 'note', kind: 'note', group: 'web', color: 0 },
    { id: 'departments/web/runs/r1/plan.md', label: 'The plan', type: 'note', kind: 'note', group: 'web', color: 0 },
  ],
  edges: [
    { source: REPORT_PATH, target: 'departments/web/runs/r2/other.md', kind: 'wikilink', relation: 'links_to' },
    { source: 'departments/web/runs/r1/plan.md', target: REPORT_PATH, kind: 'wikilink', relation: 'links_to' },
  ],
  truncated: false,
  clustered: false,
}

export const enc = encodeURIComponent
