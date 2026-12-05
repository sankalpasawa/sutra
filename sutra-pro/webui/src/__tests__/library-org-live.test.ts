import { mapLibraryTemplates, mapOrgChart, parseSkill } from '../api/live'

describe('mapLibraryTemplates', () => {
  // shaped like /api/vault/tree's library.templates (real fields only)
  const cards = mapLibraryTemplates([
    { path: 'library/hld/components/flow-pilates/v2.md', title: 'Flow Pilates Studio Components', kind: 'template', artifact: 'hld', version: 2, template_kind: 'specialised' },
    { path: 'library/prd/generic.md', title: 'PRD generic template', kind: 'template', artifact: 'prd', version: 1, template_kind: 'generic' },
    { path: 'library/agent_hld/generic.md', title: 'AGENT_HLD generic template', kind: 'template', artifact: 'agent_hld', version: 1, template_kind: 'generic' },
    { path: 'library/skills/x.md', title: 'Not a template', kind: 'skill' },
  ])

  it('keeps only templates: the bases first, then by type and name', () => {
    expect(cards.map((c) => c.name)).toEqual(['AGENT_HLD generic template', 'PRD generic template', 'Flow Pilates Studio Components'])
  })

  it('labels the artifact type and the version from the real fields', () => {
    expect(cards.map((c) => [c.type, c.version])).toEqual([
      ['Agent HLD', 'v1'],
      ['PRD', 'v1'],
      ['HLD', 'v2'],
    ])
  })

  it('marks a specialised template Extended and a base none — no invented authors or reuse counts', () => {
    expect(cards[2]).toMatchObject({ action: 'extended', meta: 'Extends hld/generic' })
    expect(cards[0].action).toBeUndefined()
    expect(cards[0].meta).toBe('The base every Agent HLD template extends')
    expect(cards.every((c) => c.by === undefined)).toBe(true)
  })
})

describe('parseSkill', () => {
  // an excerpt of the real library/skills/money-movement.md
  const doc = `# Money movement

> A skill (a practice pack): A team that moves or posts money.

## Identity

- **ask**: A payment above the owner's line is put to the owner and never done on its own.
- **always**: Every money effect names its source record before it is judged.

## Adaptation

- **always**: A change to anything that moves money is proposed with a dry run first.
- Not a rule, just prose.

## Audit

- **never**: Pass a money effect without its source record.`

  it('reads each tagged rule, led by the function it guides', () => {
    const { rules, functions } = parseSkill(doc)
    expect(functions).toEqual(['Identity', 'Adaptation', 'Audit'])
    expect(rules.map((r) => r.tag)).toEqual(['ask', 'always', 'always', 'never'])
    expect(rules[0].text).toBe("Identity — A payment above the owner's line is put to the owner and never done on its own.")
  })

  it('finds nothing in a document with no tagged rules', () => {
    expect(parseSkill('# Empty\n\nJust words.')).toEqual({ rules: [], functions: [] })
  })
})

describe('mapOrgChart', () => {
  it('draws every unit as a node and every parent link as an edge', () => {
    const g = mapOrgChart([
      { id: 'root', kind: 'root', name: 'Root', parent_id: null },
      { id: 'sales', kind: 'department', name: 'Sales', parent_id: 'root' },
      { id: 'emea', kind: 'division', name: 'EMEA', parent_id: 'sales' },
      { id: 'orphan', kind: 'division', name: 'Orphan', parent_id: 'gone' },
    ])
    expect(g.nodes.map((n) => [n.label, n.size])).toEqual([
      ['Root', 1.6],
      ['Sales', 1.2],
      ['EMEA', 0.95],
      ['Orphan', 0.95],
    ])
    expect(g.edges).toEqual([
      { source: 'root', target: 'sales', kind: 'relation' },
      { source: 'sales', target: 'emea', kind: 'relation' },
    ])
  })

  it('is a single node on a fresh install', () => {
    expect(mapOrgChart([{ id: 'root', kind: 'root', name: 'Root', parent_id: null }])).toMatchObject({
      nodes: [{ id: 'root' }],
      edges: [],
    })
  })
})
