import type { ReactElement } from 'react'
import { Canvas } from '@react-three/fiber'
import type { GraphStageProps } from '../components/graph/graphModel'
import { SCENE_CAMERA, SceneBody, useColours } from './SceneParts'

/** The Agent Org WORKFLOW graph as a react-three-fiber scene: every department, division, function and step as a box in the scene,
 *  their tree links and hand-offs as lines, coloured by what each is doing now (the theme's tokens). Drag to pan, scroll to zoom, Fit
 *  to come back; a click on a box is `onActivate`. Draws a frame only when something changed (no animation), so it is also the still
 *  picture `prefers-reduced-motion` wants; WorkflowGraphPane still hands those viewers, and browsers without WebGL, the 2D fallback.
 *  Default export so React.lazy can keep Three.js out of the flat screens. */
export default function WorkflowScene(stage: GraphStageProps): ReactElement {
  const colours = useColours()
  return (
    <div className="wgstage wgscene" role="group" aria-label={stage.title}>
      <Canvas frameloop="demand" camera={SCENE_CAMERA} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
        {colours && <SceneBody stage={{ ...stage, marks: undefined, ring: null, dim: null }} colours={colours} />}
      </Canvas>
      {stage.layout.nodes.length === 0 && <p className="wgempty">Nothing to draw yet.</p>}
    </div>
  )
}
