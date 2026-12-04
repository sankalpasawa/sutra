import { useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import {
  EMPTY_VIEW,
  MOCK_CHART,
  MOCK_WORKFLOW,
  fetchChartNotes,
  fetchOrgChartGraph,
  fetchWorkflowGraph,
  mapOrgChartView,
  mapWorkflowGraph,
  type OrgView,
} from '../api/graph'

export type OrgLoad = 'loading' | 'ready' | 'error'

/** Both live views of the Agent Org: the workflow graph (GET /api/graph) and the
 *  org chart (GET /api/chart), plus the one-line drift summary (GET /api/chart/notes). */
export interface OrgChartsState {
  status: OrgLoad
  /** The workflow graph: departments, functions and steps, coloured by live state. */
  workflow: OrgView
  /** The org chart: root → departments → divisions. */
  chart: OrgView
  /** What has drifted in the chart, one line — '' when nothing has. */
  changeLine: string
}

/** Events that change what the Agent Org shows. */
const REFRESH_ON = new Set(['graph.updated', 'chart.changed', 'chart.approval', 'node.updated', 'server.resync'])

const mockState = (): OrgChartsState => ({
  status: 'ready',
  workflow: mapWorkflowGraph(MOCK_WORKFLOW),
  chart: mapOrgChartView(MOCK_CHART),
  changeLine: '',
})

/** The Agent Org's live data. Served app: GET /api/graph + /api/chart (+ /api/chart/notes),
 *  starting empty while loading and refreshing on graph/chart events; on error it shows the
 *  honest empty/error state — never the sample org. A failed refresh keeps what is shown.
 *  Vite dev / tests: a synchronous mock, so the 3D view still renders with no backend. */
export function useOrgChart(): OrgChartsState {
  const [state, setState] = useState<OrgChartsState>(() =>
    LIVE ? { status: 'loading', workflow: EMPTY_VIEW, chart: EMPTY_VIEW, changeLine: '' } : mockState(),
  )

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    const load = (): void => {
      Promise.all([fetchWorkflowGraph(), fetchOrgChartGraph()])
        .then(async ([workflow, chart]) => {
          if (!alive) return
          const changeLine = await fetchChartNotes().catch(() => '')
          if (alive) setState({ status: 'ready', workflow, chart, changeLine })
        })
        .catch(() => {
          if (!alive) return
          // a failed refresh keeps what is shown; only a first load turns into an error
          setState((prev) =>
            prev.status === 'ready' ? prev : { status: 'error', workflow: EMPTY_VIEW, chart: EMPTY_VIEW, changeLine: '' },
          )
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) load()
    }, ['graph', 'chart', 'node', 'server'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  return state
}
