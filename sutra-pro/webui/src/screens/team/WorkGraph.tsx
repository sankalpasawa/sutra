import { lazy, Suspense, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useReducedMotion } from 'framer-motion'
import type { ProjectEdge, ProjectNode } from '../../api/project'
import { getRunGraph } from '../../api/runGraph'
import type { RunGraph } from '../../api/runGraph'
import { StepFlow2D } from '../../components/graph/StepFlow2D'
import { WebGLBoundary } from '../../three/WebGLBoundary'
import { layout } from '../project/projectGraph'
import type { GraphLayout } from '../project/projectGraph'
import '../../components/graph/step-flow.css'

// Three.js is code-split: the scene loads only when a motion-allowed graph actually renders.
const StepFlowScene = lazy(() => import('../../three/StepFlowScene'))

const POLL_MS = 4000

/** A workflow's status as the step flow colours it (the project page's node states). */
const STATE: Record<string, ProjectNode['state']> = {
  registered: 'queued',
  held: 'planned',
  running: 'running',
  done: 'done',
  failed: 'failed',
  superseded: 'cancelled',
}

/** Both orientations of the graph: a box per part in columns by level, a line per "needs", a dashed line between two parts still to build
 *  that write the same file (so one waits). Null when there is nothing to draw. */
export function workGraphLayouts(g: RunGraph): { horizontal: GraphLayout; vertical: GraphLayout; count: number } | null {
  if (g.nodes.length === 0) return null
  const nodes = g.nodes.map(
    (n) => ({ id: n.id, project_id: '', role: 'worker', title: n.name ? `${n.id} ${n.name}` : n.id, state: STATE[n.status] ?? 'planned' }) as ProjectNode,
  )
  const edges: ProjectEdge[] = []
  for (const e of g.edges) {
    if (e.type === 'needs') edges.push({ from: e.from, to: e.to, kind: 'depends_on' })
    else if (e.type === 'conflict') edges.push({ from: e.a, to: e.b, kind: 'conflict' })
  }
  const deep: Record<string, number> = {}
  for (const n of g.nodes) deep[n.id] = n.level ?? 0
  return { horizontal: layout(nodes, edges, deep, false, {}), vertical: layout(nodes, edges, deep, true, {}), count: nodes.length }
}

const andList = (xs: string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
export const secondsText = (s: number): string => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`)

/** The line under the graph: how many builders work at once. */
export function capText(cap: number): string {
  return cap > 1
    ? `Up to ${cap} parts are built at the same time. A dashed line means two parts write the same file, so one waits for the other.`
    : 'Parts are built one at a time.'
}

/** The run's graph.json, read again every few seconds while the run is working. */
export function useRunGraph(dept: string, run: string | undefined, live: boolean): RunGraph | null {
  const [graph, setGraph] = useState<RunGraph | null>(null)
  useEffect(() => {
    let gone = false
    const load = (): void => {
      void getRunGraph(dept, run).then((g) => {
        if (!gone) setGraph(g)
      })
    }
    load()
    const timer = live ? window.setInterval(load, POLL_MS) : undefined
    return () => {
      gone = true
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [dept, run, live])
  return graph
}

/** "How the work ran": the run's parts as a graph (what each waits for, which write the same file) and every group of parts that were built
 *  at the same time. A Three.js scene, or the flat drawing when the viewer prefers reduced motion or WebGL cannot run. */
export function WorkGraph({ dept, run, live }: { dept: string; run?: string; live: boolean }): ReactElement | null {
  const reduce = useReducedMotion()
  const graph = useRunGraph(dept, run, live)
  if (!graph) return null
  const layouts = workGraphLayouts(graph)
  if (!layouts) return null
  const label = `${layouts.count} ${layouts.count === 1 ? 'part' : 'parts'} and what each waits for`
  const flat = <StepFlow2D horizontal={layouts.horizontal} vertical={layouts.vertical} label={label} />
  return (
    <section className="pw-graph-sec" aria-labelledby="work-graph-h">
      <h2 id="work-graph-h">How the work ran</h2>
      {reduce ? (
        flat
      ) : (
        <WebGLBoundary fallback={flat}>
          <Suspense fallback={<div className="graph-loading">Loading the parts…</div>}>
            <StepFlowScene horizontal={layouts.horizontal} vertical={layouts.vertical} label={label} />
          </Suspense>
        </WebGLBoundary>
      )}
      <p className="pw-note">{capText(graph.cap)}</p>
      {graph.live && graph.live.members.length > 1 && (
        <p className="pw-note" role="status">{`Building together now: ${andList(graph.live.members)}.`}</p>
      )}
      {graph.cycles.length > 0 && (
        <p className="pw-note">
          {graph.cycles.map((c) => `${andList(c)} wait for each other, so none of them can start.`).join(' ')}
        </p>
      )}
      {graph.waves.length > 0 && (
        <ul className="pw-note" aria-label="Parts built at the same time">
          {graph.waves.map((w) => (
            <li key={w.wave}>
              {`${andList(w.members)} were built together in ${secondsText(w.seconds)}; one after another they would have taken about ${secondsText(w.builderSeconds)}.`}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
