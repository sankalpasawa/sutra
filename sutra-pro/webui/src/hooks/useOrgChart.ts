import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import {
  EMPTY_VIEW,
  MOCK_CHANGES,
  MOCK_CHART,
  MOCK_WORKFLOW,
  chartToWire,
  mapChartNotes,
  mapOrgChartView,
  mapWorkflowGraph,
  type ChartChangeOut,
  type ChartNodeOut,
  type ChartNotesOut,
  type ChartViewOut,
  type GraphViewOut,
  type GraphViewWire,
  type OrgView,
} from '../api/graph'
import type { LiveState } from '../components/graph/graphModel'

export type OrgLoad = 'loading' | 'ready' | 'error'

export interface OrgChartsState {
  status: OrgLoad
  /** The workflow graph mapped to the 3D GraphData (kept for the legacy Map / List fallback). */
  workflow: OrgView
  /** The org chart mapped to the 3D GraphData. */
  chart: OrgView
  /** What has drifted in the chart, one line — '' when nothing has. */
  changeLine: string
  /** The raw workflow wire for the SVG engine (GET /api/graph). */
  workflowWire: GraphViewWire
  /** The org-chart wire for the SVG engine (chartToWire of GET /api/chart). */
  chartWire: GraphViewWire
  /** The org chart's nodes, for the find parent map and node cards. */
  chartNodes: ChartNodeOut[]
  /** The change log (GET /api/chart/changes). */
  changes: ChartChangeOut[]
  /** The structured drift notes (GET /api/chart/notes). */
  notes: ChartNotesOut
  /** Whether updates arrive over SSE ('live'), by the 2s poll ('polling'), or not at all ('offline'). */
  live: LiveState
}

export interface OrgChartOpts {
  /** Overview (chart) or Detail (full) — the level the workflow graph is fetched at. */
  level?: 'chart' | 'full'
  /** This-team filter: when set, only this team's subtree is fetched (GET /api/graph?dept=). */
  deptFilter?: string | null
}

const REFRESH_ON = new Set(['graph.updated', 'chart.changed', 'chart.approval', 'node.updated', 'server.resync'])
const POLL_MS = 2000
const STALE_MS = 5000 // no SSE event for this long → trust the poll, show 'polling'

const mockState = (): OrgChartsState => ({
  status: 'ready',
  workflow: mapWorkflowGraph(MOCK_WORKFLOW),
  chart: mapOrgChartView(MOCK_CHART),
  changeLine: '',
  workflowWire: MOCK_WORKFLOW,
  chartWire: chartToWire(MOCK_CHART),
  chartNodes: MOCK_CHART,
  changes: MOCK_CHANGES,
  notes: { notes: [], total: 0 },
  live: 'live',
})

/** The Agent Org's live data: the workflow graph (GET /api/graph?level=&dept=), the org chart
 *  (GET /api/chart), the change log (GET /api/chart/changes) and the drift notes (GET /api/chart/notes).
 *  It starts empty while loading and refreshes on graph/chart events, with a 2s poll as a fallback when
 *  the stream goes quiet; on a first-load error it shows the honest empty/error state — never the sample
 *  org — and a failed refresh keeps what is shown. Vite dev / tests: a synchronous mock. */
export function useOrgChart(opts: OrgChartOpts = {}): OrgChartsState {
  const level = opts.level ?? 'chart'
  const deptFilter = opts.deptFilter ?? null
  const [state, setState] = useState<OrgChartsState>(() =>
    LIVE
      ? {
          status: 'loading',
          workflow: EMPTY_VIEW,
          chart: EMPTY_VIEW,
          changeLine: '',
          workflowWire: { nodes: [], edges: [] },
          chartWire: { nodes: [], edges: [] },
          chartNodes: [],
          changes: [],
          notes: { notes: [], total: 0 },
          live: 'polling',
        }
      : mockState(),
  )
  const lastEventAt = useRef(0)

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    const graphPath = `/api/graph?level=${level}${deptFilter ? `&dept=${encodeURIComponent(deptFilter)}` : ''}`
    const load = (fromPoll: boolean): void => {
      Promise.all([
        api.get<GraphViewOut>(graphPath),
        api.get<ChartViewOut>('/api/chart'),
        api.get<ChartNotesOut>('/api/chart/notes').catch(() => ({ notes: [], total: 0 }) as ChartNotesOut),
        api.get<ChartChangeOut[]>('/api/chart/changes?limit=50&newest=true').catch(() => [] as ChartChangeOut[]),
      ])
        .then(([workflowWire, chartView, notes, changes]) => {
          if (!alive) return
          const chartNodes = Array.isArray(chartView?.nodes) ? chartView.nodes : []
          const since = Date.now() - lastEventAt.current
          setState({
            status: 'ready',
            workflow: mapWorkflowGraph(workflowWire ?? {}),
            chart: mapOrgChartView(chartNodes),
            changeLine: mapChartNotes(notes ?? {}),
            workflowWire: (workflowWire ?? { nodes: [], edges: [] }) as GraphViewWire,
            chartWire: chartToWire(chartNodes),
            chartNodes,
            changes: Array.isArray(changes) ? changes : [],
            notes: notes ?? { notes: [], total: 0 },
            live: fromPoll && since > STALE_MS ? 'polling' : 'live',
          })
        })
        .catch(() => {
          if (!alive) return
          setState((prev) =>
            prev.status === 'ready'
              ? { ...prev, live: 'offline' }
              : {
                  status: 'error',
                  workflow: EMPTY_VIEW,
                  chart: EMPTY_VIEW,
                  changeLine: '',
                  workflowWire: { nodes: [], edges: [] },
                  chartWire: { nodes: [], edges: [] },
                  chartNodes: [],
                  changes: [],
                  notes: { notes: [], total: 0 },
                  live: 'offline',
                },
          )
        })
    }
    load(false)
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) {
        lastEventAt.current = Date.now()
        setState((prev) => (prev.status === 'ready' ? { ...prev, live: 'live' } : prev))
        load(false)
      }
    }, ['graph', 'chart', 'node', 'server'])
    // the 2s poll fallback: re-reads when the stream has gone quiet
    const poll = setInterval(() => {
      if (Date.now() - lastEventAt.current > STALE_MS) load(true)
    }, POLL_MS)
    return () => {
      alive = false
      unsubscribe()
      clearInterval(poll)
    }
  }, [level, deptFilter])

  return state
}
