/** WorkflowGraphPane — the one face of the Agent Org graphs (the workflow graph and the org chart), the component the screen mounts.
 *
 *  The picture is a react-three-fiber scene (three/WorkflowScene, three/OrgChartScene), lazy-loaded inside WebGLBoundary. The 2D
 *  renderer (WorkflowGraph2D) is only the fallback: it draws the SAME layout when the viewer prefers reduced motion, when this
 *  browser has no WebGL, or when the scene fails to start. The List view is a collapsed outline, not a graph surface, so it is the 2D
 *  module's GraphList in every case. Around whichever one shows, the pane owns what every stage shares: the summary line, the
 *  live/polling/offline chip, Fit, the keep-the-last-good-picture banner and the screen-reader sentence on what changed. Fetching,
 *  the toggles that refetch and the live state live in the screen; this component is the picture. */
import { lazy, Suspense, useState } from 'react'
import type { ReactElement } from 'react'
import { useReducedMotion } from 'framer-motion'
import { WebGLBoundary } from '../../three/WebGLBoundary'
import { summary as summaryOf } from '../../three/graphRender'
import { GraphList, WorkflowGraph2D } from './WorkflowGraph2D'
import { useGraphChanges, useGraphLayout, type GraphStageProps, type WorkflowGraphProps } from './graphModel'
import { webglAvailable } from './webgl'

// Three.js is code-split here: it loads only when a motion-allowed graph with WebGL is shown.
const WorkflowScene = lazy(() => import('../../three/WorkflowScene'))
const OrgChartScene = lazy(() => import('../../three/OrgChartScene'))

export function WorkflowGraphPane(props: WorkflowGraphProps): ReactElement {
  const { wire, mode = 'graph', view, selectedId, onSelect, onOpen, marks, ring, unread, live = 'offline', error, onRetry, dim } = props
  const { layout, graph, badData } = useGraphLayout(wire)
  const { fresh, sentence } = useGraphChanges(graph)
  const [fitTick, setFitTick] = useState(0)
  const reduce = useReducedMotion() === true
  const [webgl] = useState(webglAvailable)

  const onActivate = (id: string): void => {
    onSelect(id)
    onOpen?.(id)
  }
  const stage: GraphStageProps | null = layout
    ? { layout, mode, selectedId, onActivate, marks, ring, unread, fresh, dim, fitTick, title: props.title ?? (mode === 'chart' ? 'Org chart' : 'Workflow graph') }
    : null

  const Scene = mode === 'chart' ? OrgChartScene : WorkflowScene
  let body: ReactElement
  if (view === 'list') {
    body = <GraphList graph={graph} selectedId={selectedId} unread={unread} fresh={fresh} onActivate={onActivate} />
  } else if (!stage) {
    body = <div className="wgstage" />
  } else if (reduce || !webgl) {
    body = <WorkflowGraph2D {...stage} />
  } else {
    body = (
      <WebGLBoundary fallback={<WorkflowGraph2D {...stage} />}>
        <Suspense fallback={<div className="graph-loading">Loading graph…</div>}>
          <Scene {...stage} />
        </Suspense>
      </WebGLBoundary>
    )
  }

  const banner = error ? error : badData && layout ? 'Showing the last good version.' : ''

  return (
    <div className="wgpane" data-mode={mode} data-view={view}>
      <div className="wghead">
        <span className="wgsum">{layout ? summaryOf(graph ?? { nodes: [] }).line : ''}</span>
        <span className={`wglive wglive-${live}`} title={live === 'live' ? 'Updates arrive as they happen' : live === 'polling' ? 'Checking every 2 seconds' : 'Not connected'}>
          {live === 'live' ? '● live' : live === 'polling' ? '○ polling' : '○ offline'}
        </span>
        {view !== 'list' && (
          <button type="button" className="wgfit linkbtn" onClick={() => setFitTick((n) => n + 1)}>
            Fit
          </button>
        )}
      </div>

      {banner && (
        <div className="wgbanner" role="alert">
          <span>{banner}</span>
          {onRetry && (
            <button type="button" className="linkbtn" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}

      {body}
      <div className="wgsr" aria-live="polite">
        {sentence}
      </div>
    </div>
  )
}
