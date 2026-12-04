import '../styles/graph-live.css'
import '../styles/workflow-graph.css'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { Project } from '../api/types'
import { marksOf, fetchFind, findLit, type ChartNodeOut, type FoundOut } from '../api/graph'
import { WorkflowGraph } from '../three/WorkflowGraph'
import { WebGLBoundary } from '../three/WebGLBoundary'
import { Icon } from '../components/ui/Icon'
import { StatusDot } from '../components/shell/StatusDot'
import { useOrgChart } from '../hooks/useOrgChart'
import { useProjects } from '../hooks/useProjects'
import { NodeDrawer } from '../components/node/NodeDrawer'
import { TeamCards } from '../components/org/TeamCards'
import { ChangeLog } from '../components/org/ChangeLog'
import { DriftNotes } from '../components/org/DriftNotes'
import { OrgNodeCard } from '../components/org/OrgNodeCard'

const SolarSystem = lazy(() => import('../three/SolarSystem'))

type View = 'workflow' | 'chart' | 'map'
type Mode = 'graph' | 'list'

const SUBTITLE: Record<View, string> = {
  workflow: 'Your live workflow: every department, function and step, coloured by what it is doing now. Drag to pan, scroll to zoom, Fit to come back.',
  chart: 'Your org: every department and division under the one it reports to. The log shows what the chat agent changed.',
  map: 'Your projects orbiting Sutra Pro — colour is status. Drag to orbit, scroll to zoom.',
}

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

/** Agent Org — the live workflow graph (GET /api/graph) and the live org chart (GET /api/chart), each as
 *  an SVG tree with box semantics or a List of the same nodes, plus a Map of the projects. The workflow
 *  graph has Overview/Detail and (with a selected team) This-team/All-teams; the org chart has the change
 *  log, the chart-notes panel, a find box and node-card actions. All read live data; on a failed load the
 *  banner shows and the last good picture stays — never a sample org. */
export function AgentOrgScreen(): ReactElement {
  const [view, setView] = useState<View>('workflow')
  const [mode, setMode] = useState<Mode>('graph')
  const [level, setLevel] = useState<'chart' | 'full'>('chart')
  const [scope, setScope] = useState<'all' | 'this'>('all')
  const [focusDept, setFocusDept] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawerId, setDrawerId] = useState<string | null>(null)
  const [changeSeq, setChangeSeq] = useState<number | null>(null)
  const [find, setFind] = useState('')
  const [findRows, setFindRows] = useState<FoundOut[]>([])

  const { projects } = useProjects()

  const org = useOrgChart({ level, deptFilter: scope === 'this' ? focusDept : null })

  // "This team" focuses on the team of the selected node (its own id when it is a department).
  const onThisTeam = (): void => {
    const n = org.workflowWire.nodes?.find((x) => x.id === selectedId)
    const dept = n ? (n.kind === 'department' ? (n.id as string) : (n.dept_id as string | null) ?? null) : null
    setFocusDept(dept)
    setScope('this')
  }

  // id-spaces differ per view; drop the selection + card on a view switch
  useEffect(() => {
    setSelectedId(null)
    setDrawerId(null)
  }, [view])

  // debounced find (chart view only)
  useEffect(() => {
    if (view !== 'chart') return
    const words = find.trim()
    if (words.length < 2) {
      setFindRows([])
      return
    }
    let alive = true
    const t = setTimeout(() => {
      fetchFind(words)
        .then((out) => alive && setFindRows(Array.isArray(out.teams) ? out.teams : []))
        .catch(() => alive && setFindRows([]))
    }, 220)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [find, view])

  const marks = useMemo(() => marksOf(org.changes, changeSeq), [org.changes, changeSeq])
  const parentOf = useMemo(() => {
    const m = new Map<string, string | null>()
    org.chartNodes.forEach((n) => m.set(n.id, n.parent_id ?? null))
    return m
  }, [org.chartNodes])
  const dim = useMemo(() => {
    if (view !== 'chart' || findRows.length === 0) return null
    const lit = findLit(findRows, parentOf)
    return { hits: new Set(lit.hits), ancestors: new Set(lit.ancestors) }
  }, [view, findRows, parentOf])

  const selectedChartNode: ChartNodeOut | null = view === 'chart' && selectedId ? org.chartNodes.find((n) => n.id === selectedId) ?? null : null
  const ring = view === 'chart' && selectedChartNode?.kind === 'department' ? selectedChartNode.id : null

  const loading = org.status === 'loading'
  const errored = org.status === 'error'
  const errorText = errored ? 'Could not load your org from Sutra Pro right now. It will fill in once the connection is back.' : null

  const stage = (): ReactElement => {
    if (view === 'map') {
      return (
        <>
          <WebGLBoundary fallback={<ProjectList projects={projects} />}>
            <Suspense fallback={<div className="graph-loading">Loading map…</div>}>
              <SolarSystem projects={projects} />
            </Suspense>
          </WebGLBoundary>
          {projects.length === 0 && <p className="org-note">No projects yet — they orbit here once you start one.</p>}
        </>
      )
    }
    if (loading) return <div className="graph-loading">Loading your org…</div>
    const wire = view === 'workflow' ? org.workflowWire : org.chartWire
    return (
      <WorkflowGraph
        wire={wire}
        mode={view === 'workflow' ? 'graph' : 'chart'}
        view={mode}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onOpen={view === 'workflow' ? (id) => setDrawerId(id) : undefined}
        marks={view === 'chart' ? marks : undefined}
        ring={ring}
        live={org.live}
        error={errorText}
        dim={dim}
      />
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
          {view === 'workflow' && (
            <>
              <div className="seg" role="group" aria-label="How much to show">
                <button type="button" className={level === 'chart' ? 'on' : ''} onClick={() => setLevel('chart')} aria-pressed={level === 'chart'}>
                  Overview
                </button>
                <button type="button" className={level === 'full' ? 'on' : ''} onClick={() => setLevel('full')} aria-pressed={level === 'full'}>
                  Detail
                </button>
              </div>
              <div className="seg" role="group" aria-label="Which teams">
                <button type="button" className={scope === 'this' ? 'on' : ''} onClick={onThisTeam} aria-pressed={scope === 'this'} disabled={!selectedId}>
                  This team
                </button>
                <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')} aria-pressed={scope === 'all'}>
                  All teams
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {view === 'workflow' && <TeamCards />}

      <div className={`org-stage${view === 'chart' ? ' org-stage-split' : ''}`}>
        <div className="org-stage-main">{stage()}</div>

        {view === 'chart' && (
          <aside className="org-side">
            <div className="org-find">
              <Icon name="search" size={15} />
              <input type="text" value={find} placeholder="Find a team or its work…" aria-label="Find a team" onChange={(e) => setFind(e.target.value)} />
            </div>
            {findRows.length > 0 && (
              <ul className="org-findrows" aria-label="Found teams">
                {findRows.map((r) => (
                  <li key={r.node_id}>
                    <button type="button" className="linkbtn" onClick={() => setSelectedId(r.node_id ?? null)}>
                      {r.address || r.team_name || r.node_id}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selectedChartNode && (
              <OrgNodeCard
                node={selectedChartNode}
                nodes={org.chartNodes}
                mark={marks[selectedChartNode.id]}
                onClose={() => setSelectedId(null)}
                onShowInGraph={(id) => {
                  setView('workflow')
                  setSelectedId(id)
                }}
                onOpenChat={(id) => setDrawerId(id)}
              />
            )}
            <ChangeLog changes={org.changes} selectedSeq={changeSeq} onSelect={(seq) => setChangeSeq((prev) => (prev === seq ? null : seq))} />
            <DriftNotes out={org.notes} onNodeClick={(id) => setSelectedId(id)} />
          </aside>
        )}
      </div>

      {drawerId && <NodeDrawer nodeId={drawerId} onClose={() => setDrawerId(null)} />}
    </div>
  )
}
