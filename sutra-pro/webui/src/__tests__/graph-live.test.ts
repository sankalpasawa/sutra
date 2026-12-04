import { renderHook, waitFor } from '@testing-library/react'
import {
  MOCK_CHART,
  MOCK_WORKFLOW,
  fetchChartNotes,
  fetchOrgChartGraph,
  fetchWorkflowGraph,
  mapChartNotes,
  mapOrgChartView,
  mapWorkflowGraph,
  type ChartNotesOut,
  type GraphViewOut,
} from '../api/graph'
import { useOrgChart } from '../hooks/useOrgChart'

// The hook's LIVE path, with fetch stubbed. The pure mappers + fetchers below don't read config.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

/* ---------------- pure mappers ---------------- */

describe('mapWorkflowGraph', () => {
  const view: GraphViewOut = {
    version: 3,
    chart_version: 2,
    nodes: [
      { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle' },
      { id: 'growth', kind: 'department', label: 'Growth', status: 'running', dept_id: 'growth' },
      { id: 'growth.audit', kind: 'function', label: 'Audit', status: 'waiting_on_you', fn: 'audit', dept_id: 'growth' },
      { id: 'step-x', kind: 'step', label: 'Ship it', status: 'fault', dept_id: 'growth', detail: 'Two checks failed.' },
    ],
    edges: [
      { src: 'root', dst: 'growth', kind: 'contains' },
      { src: 'growth', dst: 'growth.audit', kind: 'has_function' },
      { src: 'growth', dst: 'ghost', kind: 'has_step' }, // dangling: dst not a node
    ],
  }
  const out = mapWorkflowGraph(view)

  it('colours each node by its live state and sizes it by kind', () => {
    const by = Object.fromEntries(out.data.nodes.map((n) => [n.id, n]))
    expect(by['growth'].color).toBe('#3e8e5e') // running -> green
    expect(by['growth.audit'].color).toBe('#d9822b') // waiting_on_you -> amber
    expect(by['step-x'].color).toBe('#b3412e') // fault -> red
    expect(by['root'].color).toBe('#8a8d86') // idle -> grey
    expect(by['growth'].size).toBe(1.2) // department
    expect(by['step-x'].size).toBe(0.8) // step
  })

  it('keeps only edges whose both ends are present', () => {
    expect(out.data.edges).toEqual([
      { source: 'root', target: 'growth', kind: 'relation' },
      { source: 'growth', target: 'growth.audit', kind: 'relation' },
    ])
  })

  it('carries state + detail into the per-node info for the List view and the card', () => {
    expect(out.info['step-x']).toEqual({
      id: 'step-x',
      label: 'Ship it',
      kind: 'step',
      state: 'fault',
      detail: 'Two checks failed.',
      color: '#b3412e',
    })
    expect(out.info['growth'].detail).toBeUndefined()
  })
})

describe('mapOrgChartView', () => {
  const out = mapOrgChartView([
    { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null },
    { id: 'growth', kind: 'department', name: 'Growth', parent_id: 'root', purpose: 'Reach the people' },
    { id: 'emea', kind: 'division', name: 'EMEA', parent_id: 'growth' },
    { id: 'orphan', kind: 'division', name: 'Orphan', parent_id: 'gone' }, // dangling parent
  ])

  it('draws a node per unit (coloured + sized by kind) and an edge per real parent link', () => {
    expect(out.data.nodes.map((n) => [n.label, n.color, n.size])).toEqual([
      ['Sutra Pro', '#9a4a2f', 1.6],
      ['Growth', '#3d5a80', 1.2],
      ['EMEA', '#2c6b45', 0.95],
      ['Orphan', '#2c6b45', 0.95],
    ])
    expect(out.data.edges).toEqual([
      { source: 'root', target: 'growth', kind: 'relation' },
      { source: 'growth', target: 'emea', kind: 'relation' },
    ])
  })

  it('keeps the purpose in info (no state on a chart node)', () => {
    expect(out.info['growth'].detail).toBe('Reach the people')
    expect(out.info['growth'].state).toBeUndefined()
  })
})

describe('mapChartNotes', () => {
  it('counts each drift kind and names how many more are hidden', () => {
    const notes: ChartNotesOut = {
      notes: [{ kind: 'overlap' }, { kind: 'overlap' }, { kind: 'no_purpose' }],
      total: 5,
    }
    expect(mapChartNotes(notes)).toBe('2 overlapping teams · 1 team with no purpose (+2 more)')
  })

  it('singularises and omits the "more" tail when nothing is hidden', () => {
    expect(mapChartNotes({ notes: [{ kind: 'quiet' }], total: 1 })).toBe('1 team nobody uses')
  })

  it('is empty when the chart has not drifted', () => {
    expect(mapChartNotes({ notes: [], total: 0 })).toBe('')
    expect(mapChartNotes({})).toBe('')
  })
})

/* ---------------- fetchers ---------------- */

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('fetchers hit the right read-only routes and map the response', () => {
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

  it('GET /api/graph → the workflow view', async () => {
    serve({ '/api/graph': [200, MOCK_WORKFLOW] })
    const out = await fetchWorkflowGraph()
    expect(calls).toEqual([{ method: 'GET', path: '/api/graph' }])
    expect(out.data.nodes.find((n) => n.id === 'growth.priority')?.color).toBe('#3e8e5e') // running
    expect(out.info['growth.audit'].state).toBe('waiting_on_you')
  })

  it('GET /api/chart → the org-chart view', async () => {
    serve({ '/api/chart': [200, { version: 1, nodes: MOCK_CHART }] })
    const out = await fetchOrgChartGraph()
    expect(calls).toEqual([{ method: 'GET', path: '/api/chart' }])
    expect(out.data.nodes.map((n) => n.id)).toEqual(['root', 'growth', 'brand', 'ops'])
    expect(out.data.edges).toContainEqual({ source: 'root', target: 'growth', kind: 'relation' })
  })

  it('GET /api/chart/notes → the drift line', async () => {
    serve({ '/api/chart/notes': [200, { notes: [{ kind: 'overlap' }, { kind: 'quiet' }], total: 2 }] })
    expect(await fetchChartNotes()).toBe('1 overlapping team · 1 team nobody uses')
    expect(calls).toEqual([{ method: 'GET', path: '/api/chart/notes' }])
  })
})

/* ---------------- the hook (LIVE) ---------------- */

describe('useOrgChart in the served app', () => {
  const serve = (bodies: Record<string, [number, unknown]>): void => {
    vi.stubGlobal('fetch', (url: string) => {
      const path = String(url).split('?')[0]
      const entry = bodies[path]
      return Promise.resolve(entry ? json(entry[0], entry[1]) : json(500, { error: { code: 'x', message: 'unexpected' } }))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('starts loading, then fills both views + the drift line from the live reads', async () => {
    serve({
      '/api/graph': [200, MOCK_WORKFLOW],
      '/api/chart': [200, { version: 1, nodes: MOCK_CHART }],
      '/api/chart/notes': [200, { notes: [{ kind: 'overlap' }], total: 1 }],
    })
    const { result } = renderHook(() => useOrgChart())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.workflow.data.nodes.some((n) => n.id === 'growth.priority')).toBe(true)
    expect(result.current.chart.data.nodes.some((n) => n.id === 'growth')).toBe(true)
    expect(result.current.changeLine).toBe('1 overlapping team')
  })

  it('shows the honest error state — never the mock — when a core read fails', async () => {
    serve({
      '/api/graph': [500, { error: { code: 'internal', message: 'down' } }],
      '/api/chart': [200, { version: 1, nodes: MOCK_CHART }],
      '/api/chart/notes': [200, { notes: [], total: 0 }],
    })
    const { result } = renderHook(() => useOrgChart())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.workflow.data.nodes).toEqual([])
    expect(result.current.chart.data.nodes).toEqual([])
  })
})
