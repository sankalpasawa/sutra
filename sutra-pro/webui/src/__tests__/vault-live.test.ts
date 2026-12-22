import {
  buildVaultTree,
  clusterGroupOf,
  fetchVaultGlobalGraph,
  fetchVaultLinks,
  fetchVaultLocalGraph,
  fetchVaultNote,
  fetchVaultResolve,
  fetchVaultSearch,
  fetchVaultTree,
  mapVaultGraph,
} from '../api/live'
import { ancestorsOf } from '../hooks/useDisclosure'
import { routeFetch, type Harness } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, enc, row } from '../test/fixtures/vault'

/** The Vault's wire -> model mapping, with the exact URLs it asks (D536, D537, D540). */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

describe('buildVaultTree', () => {
  const tree = buildVaultTree(TREE)

  it('keys the groups d:<ref>, r:<ref>/<run>, lib, lib:skills, notes, tr, tr:<ref>/<run>, and a note by its path', () => {
    expect(tree.roots.map((r) => r.key)).toEqual(['d:web', 'd:ops', 'unfiled', 'lib', 'notes', 'tr'])
    const web = tree.roots[0]
    expect(web.children.map((c) => c.key)).toEqual(['r:web/r1', 'r:web/r2'])
    expect(tree.roots[2].children.map((c) => c.key)).toEqual(['departments/web/loose.md']) // the top-level Unfiled folder
    expect(tree.roots[3].children.map((c) => c.key)).toEqual(['lib:skills']) // D785: the vault tree's library holds skills only
    expect(tree.roots[5].children.map((c) => c.key)).toEqual(['tr:web/r1'])
  })

  it('every note knows its parent, so a selection can open exactly its ancestors', () => {
    const p = tree.parentOf
    expect(ancestorsOf(p, REPORT_PATH)).toEqual(['d:web', 'r:web/r1'])
    expect(ancestorsOf(p, 'library/skills/payments.md')).toEqual(['lib', 'lib:skills'])
    expect(ancestorsOf(p, 'transcripts/web/r1/chat.md')).toEqual(['tr', 'tr:web/r1'])
    expect(ancestorsOf(p, 'departments/web/loose.md')).toEqual(['unfiled'])
    expect(ancestorsOf(p, 'notes/mine.md')).toEqual(['notes'])
    expect(ancestorsOf(p, 'library/prd/not-listed.md')).toEqual([]) // a note the tree does not hold
  })

  it('counts the live notes under a group; a struck row is listed and never counted', () => {
    const t = buildVaultTree({ ...TREE, notes: [row('notes/a.md', 'A'), row('notes/b.md', 'B', { missing: true })] })
    const notes = t.roots.find((r) => r.key === 'notes')!
    expect(notes.children.map((c) => [c.label, c.count, c.missing])).toEqual([
      ['A', 1, false],
      ['B', 0, true],
    ])
    expect(notes.count).toBe(1)
  })

  it('keeps the first of a path that is listed twice, and drops a row with no path', () => {
    const t = buildVaultTree({ ...TREE, notes: [row('notes/a.md', 'A'), row('notes/a.md', 'A again'), { title: 'no path' }] })
    expect(t.roots.find((r) => r.key === 'notes')!.children.map((c) => c.label)).toEqual(['A'])
  })

  it('an unfiled note of a department that is not listed gets a group of its own', () => {
    const t = buildVaultTree({ ...TREE, unfiled: [{ ...row('departments/gone/x.md', 'X'), department: 'gone' }] })
    const orphan = t.roots.find((r) => r.key === 'unfiled')!
    expect(orphan.children.map((c) => c.key)).toEqual(['departments/gone/x.md'])
    expect(t.parentOf.get('departments/gone/x.md')).toBe('unfiled')
  })

  it('carries `truncated` and the row count', () => {
    expect(buildVaultTree({ ...TREE, truncated: true, doc_rows: 4000 })).toMatchObject({ truncated: true, rows: 4000 })
    expect(buildVaultTree(TREE).truncated).toBe(false)
  })

  it('an empty answer is an empty tree, not a sample', () => {
    expect(buildVaultTree({}).roots).toEqual([])
  })
})

describe('fetchVaultTree', () => {
  it('asks GET /api/vault/tree and nothing else', async () => {
    h = routeFetch({ 'GET /api/vault/tree': TREE })
    const t = await fetchVaultTree()
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/tree' }])
    expect(t.roots).toHaveLength(6)
  })
})

describe('fetchVaultNote: the breadcrumb is text, never an object', () => {
  const docWith = (filing: unknown): object => ({ ...REPORT_DOC, filing })

  it('draws department / run from the objects the server sends', async () => {
    h = routeFetch({
      [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: docWith({ department: { ref: 'web', name: 'Web' }, run: { id: 'r1', title: 'Build it' }, agent: null }),
    })
    const note = await fetchVaultNote(REPORT_PATH)
    expect(note.crumb).toBe('Web / Build it')
    expect(note.crumb).not.toContain('[object')
    expect(h.calls()).toEqual([{ method: 'GET', url: `/api/vault/doc?path=departments%2Fweb%2Fruns%2Fr1%2Freport.md` }])
  })

  it('adds the builder, and is empty for a note filed nowhere', async () => {
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC })
    expect((await fetchVaultNote(REPORT_PATH)).crumb).toBe('Web Design / Take the decisions for me / identity')
    h.restore()
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: docWith({ department: null, run: null, agent: null }) })
    expect((await fetchVaultNote(REPORT_PATH)).crumb).toBe('')
  })

  it('splits the lede from the body once, and drops the H1 that repeats the title', async () => {
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC })
    const note = await fetchVaultNote(REPORT_PATH)
    expect(note.lede).toBe('Brief: Can you build a pilates studio site?')
    expect(note.body.startsWith('**Outcome:** Paused')).toBe(true)
    expect(note.body).not.toContain('Brief:')
    expect(note.body).not.toMatch(/^# /m)
  })

  it('starts with the doc\'s own backlinks and the note alone as its graph; links come from /links', async () => {
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC })
    const note = await fetchVaultNote(REPORT_PATH)
    expect(note.links).toEqual([])
    expect(note.backlinks).toEqual([{ id: 'departments/web/runs/r1/plan.md', title: 'The plan', note: 'links here' }])
    expect(note.graph.nodes.map((n) => n.id)).toEqual([REPORT_PATH])
  })
})

describe('fetchVaultLinks', () => {
  it('asks GET /api/vault/links?path= and keeps only links that resolve to a note', async () => {
    h = routeFetch({ [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: REPORT_LINKS })
    const got = await fetchVaultLinks(REPORT_PATH)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/links?path=departments%2Fweb%2Fruns%2Fr1%2Freport.md' }])
    expect(got.links).toEqual([{ id: 'departments/web/runs/r2/other.md', title: 'Other note', note: 'links to' }])
    expect(got.backlinks).toEqual([{ id: 'departments/web/runs/r1/plan.md', title: 'The plan', note: 'see the report' }])
  })

  it('lists a note once however many times it links', async () => {
    const twice = { ...REPORT_LINKS, outgoing: [REPORT_LINKS.outgoing[0], REPORT_LINKS.outgoing[0]] }
    h = routeFetch({ [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: twice })
    expect((await fetchVaultLinks(REPORT_PATH)).links).toHaveLength(1)
  })
})

describe('the graphs', () => {
  it('local: asks GET /api/vault/graph?scope=local&path=, draws the centre larger and a wikilink as a wikilink', async () => {
    h = routeFetch({ [`GET /api/vault/graph?scope=local&path=${enc(REPORT_PATH)}`]: REPORT_GRAPH })
    const g = await fetchVaultLocalGraph(REPORT_PATH)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/graph?scope=local&path=departments%2Fweb%2Fruns%2Fr1%2Freport.md' }])
    expect(g.nodes.length).toBeGreaterThan(1)
    expect(g.nodes.find((n) => n.id === REPORT_PATH)!.size).toBe(1.3)
    expect(g.nodes.find((n) => n.id === 'departments/web/runs/r2/other.md')!.size).toBeUndefined()
    expect(g.edges.every((e) => e.kind === 'wikilink')).toBe(true)
  })

  it('global: asks scope=global, or scope=global&expand=<group>, and reads clustered/expand from the answer', async () => {
    const clustered = {
      clustered: true,
      expand: null,
      nodes: [
        { id: 'group:library', label: 'Library', group: 'library', color: 1, count: 118 },
        { id: 'group:web', label: 'Web', group: 'web', color: 0, count: 4 },
      ],
      edges: [{ source: 'group:web', target: 'group:library', kind: 'cluster' }],
    }
    h = routeFetch({
      'GET /api/vault/graph?scope=global': clustered,
      'GET /api/vault/graph?scope=global&expand=web': { ...clustered, expand: 'web', nodes: [{ id: 'departments/web/a.md', label: 'A', color: 0 }], edges: [] },
      'GET /api/vault/graph?scope=global&expand=a%2Fb%20c': { clustered: true, expand: 'a/b c', nodes: [], edges: [] },
    })
    const top = await fetchVaultGlobalGraph()
    expect(top.clustered).toBe(true)
    expect(top.expand).toBeNull()
    expect(top.graph.nodes.map((n) => n.label)).toEqual(['Library (118)', 'Web (4)'])
    expect(top.graph.nodes[0].size).toBeCloseTo(2.04, 2) // 1 + log10(118) / 2
    expect(top.graph.nodes[1].size).toBeCloseTo(1.3, 2) // 1 + log10(4) / 2
    expect(top.graph.edges).toEqual([{ source: 'group:web', target: 'group:library', kind: 'relation' }])

    const opened = await fetchVaultGlobalGraph('web')
    expect(opened.expand).toBe('web')
    expect(opened.graph.nodes.map((n) => n.id)).toEqual(['departments/web/a.md'])
    expect((await fetchVaultGlobalGraph('a/b c')).expand).toBe('a/b c')
    expect(h.calls().map((c) => c.url)).toEqual([
      '/api/vault/graph?scope=global',
      '/api/vault/graph?scope=global&expand=web',
      '/api/vault/graph?scope=global&expand=a%2Fb%20c',
    ])
  })

  it('global: an unclustered answer (no clustered field) is every note, not clustered', async () => {
    h = routeFetch({ 'GET /api/vault/graph?scope=global': { nodes: [{ id: 'a.md', label: 'A' }], edges: [] } })
    const g = await fetchVaultGlobalGraph()
    expect(g.clustered).toBe(false)
    expect(g.expand).toBeNull()
    expect(g.graph.nodes[0].label).toBe('A')
  })

  it('names the group of a cluster node and of nothing else', () => {
    expect(clusterGroupOf('group:web')).toBe('web')
    expect(clusterGroupOf('group:')).toBeNull()
    expect(clusterGroupOf('departments/web/a.md')).toBeNull()
  })

  it('maps a palette index to a colour and a typed edge to a relation', () => {
    const g = mapVaultGraph({ nodes: [{ id: 'a', label: 'A', color: 7 }, { id: 'b' }], edges: [{ source: 'a', target: 'b', kind: 'typed' }] })
    expect(g.nodes[0].color).toBe('#2C6B45') // 7 % 6 = 1
    expect(g.nodes[1]).toMatchObject({ label: 'b', color: '#8A8D86' })
    expect(g.edges).toEqual([{ source: 'a', target: 'b', kind: 'relation' }])
  })
})

describe('fetchVaultResolve', () => {
  it('asks GET /api/vault/resolve?ref=&source= and returns the path of a document', async () => {
    h = routeFetch({ [`GET /api/vault/resolve?ref=Other%20note&source=${enc(REPORT_PATH)}`]: { target: { type: 'doc', path: 'departments/web/runs/r2/other.md' } } })
    expect(await fetchVaultResolve('Other note', REPORT_PATH)).toBe('departments/web/runs/r2/other.md')
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/resolve?ref=Other%20note&source=departments%2Fweb%2Fruns%2Fr1%2Freport.md' }])
  })

  it('leaves `source` out when no note is open, and answers null for a department', async () => {
    h = routeFetch({ 'GET /api/vault/resolve?ref=web': { target: { type: 'department', ref: 'web', name: 'Web' } } })
    expect(await fetchVaultResolve('web', '')).toBeNull()
  })
})

describe('fetchVaultSearch', () => {
  it('asks GET /api/vault/search?q=&offset=&limit= and maps the page with the whole count', async () => {
    h = routeFetch({
      'GET /api/vault/search?q=pilates%20studio&offset=20&limit=20': {
        query: 'pilates studio',
        documents: [{ path: 'a.md', title: 'A', label: 'A label', filing: { department: 'Web', run: 'Build it' }, snippet: '...pilates...' }, { title: 'no path' }],
        records: [],
        counts: { documents: 45, records: 0 },
        truncated: true,
      },
    })
    const page = await fetchVaultSearch('pilates studio', 20, 20)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/search?q=pilates%20studio&offset=20&limit=20' }])
    expect(page).toEqual({ query: 'pilates studio', total: 45, hits: [{ id: 'a.md', title: 'A label', where: 'Web / Build it', snippet: '...pilates...' }] })
  })
})
