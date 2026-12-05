import { renderHook, waitFor } from '@testing-library/react'
import {
  mapChartNotes,
  mapOrgChartView,
  mapWorkflowGraph,
  type ChartNotesOut,
  type GraphViewOut,
} from '../api/graph'
import { useOrgChart } from '../hooks/useOrgChart'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { CHART_FIXTURE, WORKFLOW_FIXTURE } from '../test/fixtures/org/graph'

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

/* ---------------- the hook (LIVE) ---------------- */

describe('useOrgChart in the served app', () => {
  let net: Harness
  afterEach(() => {
    const stray = net.unmatched()
    net.restore()
    expect(stray).toEqual([])
  })

  it('starts loading, then reads the four exact routes and fills both views + the drift line', async () => {
    net = routeFetch({
      'GET /api/graph?level=chart': WORKFLOW_FIXTURE,
      'GET /api/chart': { version: 1, nodes: CHART_FIXTURE },
      'GET /api/chart/notes': { notes: [{ kind: 'overlap' }], total: 1 },
      'GET /api/chart/changes?limit=50&newest=true': [],
    })
    const { result } = renderHook(() => useOrgChart())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.workflow.data.nodes.some((n) => n.id === 'growth.priority')).toBe(true)
    expect(result.current.chart.data.nodes.some((n) => n.id === 'growth')).toBe(true)
    expect(result.current.changeLine).toBe('1 overlapping team')
    expect(net.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([
      'GET /api/chart',
      'GET /api/chart/changes?limit=50&newest=true',
      'GET /api/chart/notes',
      'GET /api/graph?level=chart',
    ])
  })

  it('the detail level and a team filter ride the graph read as ?level=full&dept=', async () => {
    net = routeFetch({
      'GET /api/graph?level=full&dept=growth%20team': WORKFLOW_FIXTURE,
      'GET /api/chart': { version: 1, nodes: CHART_FIXTURE },
      'GET /api/chart/notes': { notes: [], total: 0 },
      'GET /api/chart/changes?limit=50&newest=true': [],
    })
    const { result } = renderHook(() => useOrgChart({ level: 'full', deptFilter: 'growth team' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
  })

  it('shows the honest error state, never the mock, when a core read fails', async () => {
    net = routeFetch({
      'GET /api/graph?level=chart': () => errorEnvelope(500, 'internal', 'down'),
      'GET /api/chart': { version: 1, nodes: CHART_FIXTURE },
      'GET /api/chart/notes': { notes: [], total: 0 },
      'GET /api/chart/changes?limit=50&newest=true': [],
    })
    const { result } = renderHook(() => useOrgChart())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.workflow.data.nodes).toEqual([])
    expect(result.current.chart.data.nodes).toEqual([])
  })
})
