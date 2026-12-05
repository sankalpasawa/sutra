import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  changeLogRows,
  chartToWire,
  fetchChartChanges,
  fetchChartNotesFull,
  fetchFind,
  findLit,
  marksOf,
  newestFirst,
  selectedChange,
  type ChartChangeOut,
  type ChartNodeOut,
} from '../api/graph'
import { CHANGES_FIXTURE } from '../test/fixtures/org/graph'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('chart marks (pure)', () => {
  it('sorts changes newest-first and selects the newest by default', () => {
    const sorted = newestFirst(CHANGES_FIXTURE)
    expect(sorted.map((c) => c.seq)).toEqual([2, 1])
    expect(selectedChange(sorted)?.seq).toBe(2)
    expect(selectedChange(sorted, 1)?.seq).toBe(1)
  })
  it('marks only an applied change, tagged by its task', () => {
    const marks = marksOf(CHANGES_FIXTURE, 2)
    expect(marks.brand).toEqual({ mark: 'add', tag: 'added by task: Coffee shop landing page' })
    // a pending / rejected change marks nothing
    const pending: ChartChangeOut[] = [{ seq: 9, status: 'pending_approval', added: ['x'] }]
    expect(marksOf(pending, 9)).toEqual({})
  })
  it('turns changes into newest-first log rows with a clock and a status note', () => {
    const rows = changeLogRows(CHANGES_FIXTURE)
    expect(rows[0].seq).toBe(2)
    expect(rows[0].summary).toBe('Added a Brand division under Growth')
    expect(rows[0].statusNote).toBe('') // applied
    const pending = changeLogRows([{ seq: 3, status: 'pending_approval', summary: 'x', at: '2026-12-03T10:00:00Z' }])
    expect(pending[0].statusNote).toBe('waiting for your yes or no')
    expect(pending[0].clock).toMatch(/^\d\d:\d\d$/) // local-time HH:MM
  })
})

describe('chartToWire', () => {
  const nodes: ChartNodeOut[] = [
    { id: 'root', kind: 'root', name: 'Root', parent_id: null, position: 0 },
    { id: 'b', kind: 'department', name: 'B', parent_id: 'root', position: 1 },
    { id: 'a', kind: 'department', name: 'A', parent_id: 'root', position: 0, purpose: 'first' },
  ]
  it('sorts by position and makes a contains edge per parent link', () => {
    const wire = chartToWire(nodes)
    expect(wire.nodes?.map((n) => n.id)).toEqual(['root', 'a', 'b'])
    expect(wire.nodes?.find((n) => n.id === 'a')?.detail).toBe('first')
    expect(wire.edges).toEqual([
      { src: 'root', dst: 'a', kind: 'contains' },
      { src: 'root', dst: 'b', kind: 'contains' },
    ])
  })
})

describe('findLit', () => {
  it('lights the matched nodes and their ancestors from the chart parent map', () => {
    const parentOf = new Map<string, string | null>([
      ['root', null],
      ['growth', 'root'],
      ['brand', 'growth'],
    ])
    const lit = findLit([{ node_id: 'brand' }], parentOf)
    expect(lit.hits).toEqual(['brand'])
    expect(lit.ancestors).toEqual(['growth', 'root'])
  })
})

describe('chart fetchers hit the right routes', () => {
  let calls: Array<{ method: string; path: string }> = []
  const serve = (bodies: Record<string, [number, unknown]>): void => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const path = String(url).split('?')[0]
      calls.push({ method: init.method ?? 'GET', path })
      const entry = bodies[path]
      return Promise.resolve(entry ? json(entry[0], entry[1]) : json(500, { error: { code: 'x', message: 'unexpected' } }))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('GET /api/chart/changes?limit=50&newest=true', async () => {
    serve({ '/api/chart/changes': [200, CHANGES_FIXTURE] })
    const rows = await fetchChartChanges()
    expect(calls).toEqual([{ method: 'GET', path: '/api/chart/changes' }])
    expect(rows.map((c) => c.seq)).toEqual([1, 2]) // the fetcher returns the wire order; the panel sorts
  })
  it('GET /api/chart/notes returns the structured notes', async () => {
    serve({ '/api/chart/notes': [200, { notes: [{ kind: 'overlap', nodes: [{ id: 'a', label: 'A' }], words: 'A looks like B', say: 'merge A into B' }], total: 1 }] })
    const out = await fetchChartNotesFull()
    expect(calls).toEqual([{ method: 'GET', path: '/api/chart/notes' }])
    expect(out.notes?.[0].say).toBe('merge A into B')
  })
  it('GET /api/find?q= only when the query is long enough', async () => {
    serve({ '/api/find': [200, { teams: [{ node_id: 'web' }], counts: {}, messages: [] }] })
    const out = await fetchFind('web')
    expect(calls).toEqual([{ method: 'GET', path: '/api/find' }])
    expect(out.teams?.[0].node_id).toBe('web')
    // a one-character query never reaches the server
    calls = []
    const empty = await fetchFind('w')
    expect(calls).toEqual([])
    expect(empty.teams).toEqual([])
  })
})
