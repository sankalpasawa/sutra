import { lazy, Suspense } from 'react'
import type { ReactElement } from 'react'
import { useReducedMotion } from 'framer-motion'
import type { ProjectSnapshot } from '../../api/project'
import { StepFlow2D } from '../../components/graph/StepFlow2D'
import { WebGLBoundary } from '../../three/WebGLBoundary'
import { graphLayouts } from './projectGraph'
import '../../components/graph/step-flow.css'

// Three.js is code-split: the scene loads only when a motion-allowed step graph actually renders.
const StepFlowScene = lazy(() => import('../../three/StepFlowScene'))

/** The steps as a flow (project_view.js `graphHtml`): columns by how far each step is from the
 *  start, a line per "comes after", a dashed line per "shares files, so waits". A Three.js scene —
 *  or, when the viewer prefers reduced motion or WebGL cannot run, the one flat 2D drawing
 *  (components/graph/StepFlow2D). `onSelectStep` is called with a step's id when it is clicked. */
export function StepGraph({
  snapshot,
  onSelectStep,
}: {
  snapshot: ProjectSnapshot
  onSelectStep?: (id: string) => void
}): ReactElement | null {
  const reduce = useReducedMotion()
  const asking: Record<string, boolean> = {}
  for (const q of snapshot.questions ?? []) asking[q.node_id] = true
  const layouts = graphLayouts(snapshot.nodes ?? [], snapshot.edges ?? [], asking)
  if (!layouts) return null
  const label = `${layouts.count} ${layouts.count === 1 ? 'step' : 'steps'} and the order they run in`
  const hasConflict = (snapshot.edges ?? []).some((e) => e.kind === 'conflict')
  const flat = (
    <StepFlow2D horizontal={layouts.horizontal} vertical={layouts.vertical} label={label} onSelectStep={onSelectStep} />
  )

  return (
    <section className="pw-graph-sec" aria-labelledby="pw-graph-h">
      <h2 id="pw-graph-h">The steps</h2>
      {reduce ? (
        flat
      ) : (
        <WebGLBoundary fallback={flat}>
          <Suspense fallback={<div className="graph-loading">Loading the steps…</div>}>
            <StepFlowScene
              horizontal={layouts.horizontal}
              vertical={layouts.vertical}
              label={label}
              onSelectStep={onSelectStep}
            />
          </Suspense>
        </WebGLBoundary>
      )}
      {hasConflict && (
        <p className="pw-note">A dashed line means two steps use the same files, so one waits for the other.</p>
      )}
    </section>
  )
}
