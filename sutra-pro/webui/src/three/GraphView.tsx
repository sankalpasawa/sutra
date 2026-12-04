import { lazy, Suspense } from 'react'
import type { ReactElement } from 'react'
import { useReducedMotion } from 'framer-motion'
import type { GraphData } from '../api/types'
import { GraphFallback2D } from './GraphFallback2D'
import { WebGLBoundary } from './WebGLBoundary'

// Three.js is code-split here: it loads only when a motion-allowed 3D graph
// actually renders, so the flat screens never pay for it.
const Graph3D = lazy(() => import('./Graph3D'))

/** Renders the graph as an animated 3D force-graph, or — when the viewer prefers
 *  reduced motion, or 3D cannot run (WebGLBoundary) — as a static 2D SVG with the
 *  same layout. */
export function GraphView({
  data,
  selectedId,
  onSelect,
  fallbackSize,
}: {
  data: GraphData
  selectedId?: string
  onSelect?: (id: string) => void
  fallbackSize?: number
}): ReactElement {
  const reduce = useReducedMotion()
  const fallback = <GraphFallback2D data={data} selectedId={selectedId} onSelect={onSelect} size={fallbackSize} />
  if (reduce) {
    return fallback
  }
  return (
    <WebGLBoundary fallback={fallback}>
      <Suspense fallback={<div className="graph-loading">Loading graph…</div>}>
        <Graph3D data={data} selectedId={selectedId} onSelect={onSelect} />
      </Suspense>
    </WebGLBoundary>
  )
}
