import '../styles/graph-live.css'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type { Project } from '../api/types'
import type { NodeState, OrgNodeInfo, OrgView } from '../api/graph'
import { GraphView } from '../three/GraphView'
import { WebGLBoundary } from '../three/WebGLBoundary'
import { Icon } from '../components/ui/Icon'
import { Pill } from '../components/ui/Pill'
import type { PillTone } from '../components/ui/Pill'
import { StatusDot } from '../components/shell/StatusDot'
import { useOrgChart } from '../hooks/useOrgChart'
import { useProjects } from '../hooks/useProjects'
import { NodeDrawer } from '../components/node/NodeDrawer'

const SolarSystem = lazy(() => import('../three/SolarSystem'))

type GraphKey = 'workflow' | 'chart'
type View = GraphKey | 'map'
type Mode = 'graph' | 'list'

const STATE_LABEL: Record<NodeState, string> = {
  idle: 'Idle',
  running: 'Running',
  waiting: 'Waiting',
  waiting_on_you: 'Waiting on you',
  fault: 'Fault',
  filed: 'Filed',
  done_unchecked: 'Done, unchecked',
  left_open: 'Left open',
  not_made: 'Not made',
}
const KIND_LABEL: Record<string, string> = {
  root: 'Org',
  department: 'Department',
  division: 'Division',
  function: 'Function',
  step: 'Step',
}
const KIND_TONE: Record<string, PillTone> = {
  department: 'blue',
  function: 'blue',
  division: 'neutral',
  root: 'neutral',
  step: 'neutral',
}

/** The one line under a row / in the card: the live state (workflow) or the kind (chart). */
function metaLabel(info: OrgNodeInfo): string {
  return info.state ? STATE_LABEL[info.state] : (KIND_LABEL[info.kind] ?? info.kind)
}

/** The Map without WebGL: the same projects as a plain list. */
function ProjectList({ projects }: { projects: Project[] }): ReactElement {
  return (
    <ul className="org-list" aria-label="Projects">
      {projects.map((p) => (
        <li key={p.id}>
          <StatusDot status={p.status} />
          {p.name}
        </li>
      ))}
    </ul>
  )
}

/** The List view: the same live nodes as a flat, selectable list (works with no WebGL). */
function NodeList({
  view,
  selectedId,
  onSelect,
}: {
  view: OrgView
  selectedId: string | null
  onSelect: (id: string) => void
}): ReactElement {
  const nodes = view.data.nodes
  if (nodes.length === 0) {
    return <p className="org-list-empty">Nothing here yet.</p>
  }
  return (
    <ul className="org-nodelist" aria-label="Nodes">
      {nodes.map((n) => {
        const info = view.info[n.id]
        return (
          <li key={n.id}>
            <button
              type="button"
              className={`org-node-row${n.id === selectedId ? ' on' : ''}`}
              aria-pressed={n.id === selectedId}
              onClick={() => onSelect(n.id)}
            >
              <span className="org-dot" style={{ background: n.color }} />
              <span className="org-row-label">{n.label}</span>
              {info && <span className="org-row-meta">{metaLabel(info)}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The inline node card — the slot a richer NodeDrawer can replace (see the integration
 *  note). Shows what the graph already knows about the clicked node; no extra request. */
function NodeCard({ info, onClose }: { info: OrgNodeInfo; onClose: () => void }): ReactElement {
  return (
    <aside className="org-card" aria-label={`${info.label} details`}>
      <div className="org-card-head">
        <h2 className="org-card-title">{info.label}</h2>
        <button type="button" className="org-card-close" onClick={onClose} aria-label="Close">
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="org-card-meta">
        <Pill tone={KIND_TONE[info.kind] ?? 'neutral'}>{KIND_LABEL[info.kind] ?? info.kind}</Pill>
        {info.state && (
          <span className="org-statechip">
            <span className="org-dot" style={{ background: info.color }} />
            {STATE_LABEL[info.state]}
          </span>
        )}
      </div>
      {info.detail && <p className="org-card-detail">{info.detail}</p>}
    </aside>
  )
}

const SUBTITLE: Record<View, string> = {
  workflow: 'Your live workflow: every department, function and step, coloured by what it is doing now. Drag to orbit, scroll to zoom.',
  chart: 'Your org: every department and division under the one it reports to. Drag to orbit, scroll to zoom.',
  map: 'Your projects orbiting Sutra Pro — colour is status. Drag to orbit, scroll to zoom.',
}

/** Agent Org — the live workflow graph (GET /api/graph) and the live org chart
 *  (GET /api/chart), each as a 3D graph or a List of the same nodes, plus a Map of
 *  the projects orbiting Sutra Pro. All read live data and start nearly empty on a
 *  fresh install, filling in as departments are added and projects run. On a failed
 *  load the stage shows an honest error — never a sample org. Without WebGL the graph
 *  falls back to 2D and the Map to a list. */
export function AgentOrgScreen(): ReactElement {
  const [view, setView] = useState<View>('workflow')
  const [mode, setMode] = useState<Mode>('graph')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const org = useOrgChart()
  const { projects } = useProjects()

  // A node id belongs to one view's id-space; dropping the selection on a view switch keeps
  // the workflow drawer (GET /api/graph/nodes/{id}) from ever being opened with a chart id.
  useEffect(() => setSelectedId(null), [view])

  const current: OrgView | null = view === 'map' ? null : view === 'workflow' ? org.workflow : org.chart
  const selected = current && selectedId ? (current.info[selectedId] ?? null) : null

  const graphBody = (): ReactElement => {
    if (!current) return <></>
    if (org.status === 'loading') return <div className="graph-loading">Loading your org…</div>
    if (org.status === 'error')
      return (
        <div className="org-error">
          Could not load your org from Sutra Pro right now. It will fill in once the connection is back.
        </div>
      )
    const emptyNote =
      current.data.nodes.length === 0
        ? view === 'workflow'
          ? 'No workflow yet — departments, functions and steps appear here as projects run.'
          : 'No org yet — departments and divisions appear here as you add them.'
        : current.data.nodes.length <= 1
          ? view === 'workflow'
            ? 'Your workflow is just its top so far — it fills in as projects run.'
            : 'Your org is just its top so far — departments and divisions appear here as you add them.'
          : null
    return (
      <>
        {mode === 'graph' ? (
          <GraphView data={current.data} selectedId={selectedId ?? undefined} onSelect={setSelectedId} fallbackSize={560} />
        ) : (
          <NodeList view={current} selectedId={selectedId} onSelect={setSelectedId} />
        )}
        {emptyNote && <p className="org-note">{emptyNote}</p>}
        {/* workflow nodes are runtime graph nodes → the live drawer (GET /api/graph/nodes/{id});
            org-chart nodes are departments/divisions → the light inline card (no such endpoint). */}
        {view === 'workflow' && selectedId && current.info[selectedId] ? (
          <NodeDrawer nodeId={selectedId} onClose={() => setSelectedId(null)} />
        ) : (
          selected && <NodeCard info={selected} onClose={() => setSelectedId(null)} />
        )}
      </>
    )
  }

  return (
    <div className="orgscreen">
      <div className="topbar org-top">
        <div>
          <h1 className="bric">Agent Org</h1>
          <div className="sub">{SUBTITLE[view]}</div>
          {view !== 'map' && org.changeLine && (
            <div className="org-drift">
              <Icon name="tune" size={14} />
              {org.changeLine}
            </div>
          )}
        </div>
        <div className="org-controls">
          <div className="seg" role="group" aria-label="View">
            <button type="button" className={view === 'workflow' ? 'on' : ''} onClick={() => setView('workflow')} aria-pressed={view === 'workflow'}>
              Workflow
            </button>
            <button type="button" className={view === 'chart' ? 'on' : ''} onClick={() => setView('chart')} aria-pressed={view === 'chart'}>
              Org chart
            </button>
            <button type="button" className={view === 'map' ? 'on' : ''} onClick={() => setView('map')} aria-pressed={view === 'map'}>
              Map
            </button>
          </div>
          {view !== 'map' && (
            <div className="seg" role="group" aria-label="Show as">
              <button type="button" className={mode === 'graph' ? 'on' : ''} onClick={() => setMode('graph')} aria-pressed={mode === 'graph'}>
                Graph
              </button>
              <button type="button" className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')} aria-pressed={mode === 'list'}>
                List
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="org-stage">
        {view === 'map' ? (
          <>
            <WebGLBoundary fallback={<ProjectList projects={projects} />}>
              <Suspense fallback={<div className="graph-loading">Loading map…</div>}>
                <SolarSystem projects={projects} />
              </Suspense>
            </WebGLBoundary>
            {projects.length === 0 && <p className="org-note">No projects yet — they orbit here once you start one.</p>}
          </>
        ) : (
          graphBody()
        )}
      </div>
    </div>
  )
}
