import type { ReactElement } from 'react'
import { Canvas } from '@react-three/fiber'
import type { GraphStageProps } from '../components/graph/graphModel'
import { SCENE_CAMERA, SceneBody, useColours } from './SceneParts'

/** The Agent Org ORG CHART as a react-three-fiber scene: the departments and divisions under the one they report to, as boxes in the
 *  scene. On top of the workflow picture it carries what the chart panel selects: the boxes the chosen change added (dashed, tagged)
 *  or moved, the ring round the team being viewed, and the find, which keeps its hits lit and fades the rest. A click on a box is
 *  `onActivate` (the screen opens its card). Draws a frame only when something changed, so it is still under reduced motion; the
 *  pane hands those viewers, and browsers without WebGL, the 2D fallback. Default export so React.lazy can split it. */
export default function OrgChartScene(stage: GraphStageProps): ReactElement {
  const colours = useColours()
  return (
    <div className="wgstage wgscene" role="group" aria-label={stage.title}>
      <Canvas frameloop="demand" camera={SCENE_CAMERA} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
        {colours && <SceneBody stage={stage} colours={colours} />}
      </Canvas>
      {stage.layout.nodes.length === 0 && <p className="wgempty">Nothing to draw yet.</p>}
    </div>
  )
}
