/** SceneParts — the pieces the two Agent Org scenes (WorkflowScene, OrgChartScene) are built from: a box (a textured plane), the edges
 *  (lines with arrow heads), and the camera rig (pan, zoom, Fit, bring a node into view). They live inside a react-three-fiber
 *  <Canvas>, which each scene file owns. Nothing here animates: the Canvas runs `frameloop="demand"`, so a frame is drawn only when
 *  something changed, and a still picture is what `prefers-reduced-motion` asks for anyway. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ElementRef, ReactElement } from 'react'
import { useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { Line, MapControls } from '@react-three/drei'
import { CanvasTexture, Shape, SRGBColorSpace } from 'three'
import { edgeLook, toneColor, type EdgeTone } from './graphRender'
import type { LaidNode, Layout } from './graphLayout'
import { centreOf, endAngle, FOV, fitView, revealShift, sampleCubic, toWorld, type Pt } from './sceneGeometry'
import { colourResolver, PAD, paintNode, specOf, type Colours, type PaintSpec } from './scenePaint'
import { useTheme } from '../lib/theme'
import type { NodeMark } from '../api/graph'
import type { GraphStageProps } from '../components/graph/graphModel'

const REVEAL_MARGIN = 40

/** The colour resolver for the theme being drawn. `null` for the first frame, until the document can be asked. */
export function useColours(): Colours | null {
  const { effective } = useTheme()
  const [colours, setColours] = useState<Colours | null>(null)
  useEffect(() => {
    const c = colourResolver()
    setColours(c)
    return () => c.dispose()
  }, [effective])
  return colours
}

/* ---------------- one box ---------------- */

export interface NodePlaneProps {
  node: LaidNode
  page: { width: number; height: number }
  selected: boolean
  mark?: NodeMark
  current: boolean
  unread: boolean
  fresh: boolean
  /** 1 for lit, less for a box the find or the hover has faded. */
  opacity: number
  colours: Colours
  onActivate: (id: string) => void
  onHover: (id: string) => void
}

export function NodePlane({ node, page, selected, mark, current, unread, fresh, opacity, colours, onActivate, onHover }: NodePlaneProps): ReactElement {
  const spec: PaintSpec = specOf(node, { selected, mark, current, unread, fresh })
  const signature = JSON.stringify(spec)
  const gl = useThree((s) => s.gl)
  // repaint only when what is drawn changes (the signature), not on every render of the parent
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    paintNode(canvas, spec, colours)
    const t = new CanvasTexture(canvas)
    t.colorSpace = SRGBColorSpace
    t.anisotropy = 4
    return t
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, colours])
  useEffect(() => () => texture.dispose(), [texture])
  // The Canvas draws on demand: ask for a frame once this box's texture is really on the plane (a frame drawn before it would be blank).
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [texture, opacity, invalidate])
  const [x, y] = centreOf(page, node)
  const cursor = (value: string): void => {
    gl.domElement.style.cursor = value
  }
  return (
    <mesh
      position={[x, y, 0]}
      userData={{ nodeId: node.id }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        // a drag that ends over a box is a pan, not a click
        if (e.delta > 4) return
        e.stopPropagation()
        onActivate(node.id)
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation()
        onHover(node.id)
        cursor('pointer')
      }}
      onPointerOut={() => {
        onHover('')
        cursor('')
      }}
    >
      <planeGeometry args={[node.w + 2 * PAD, node.h + 2 * PAD]} />
      <meshBasicMaterial map={texture} transparent opacity={opacity} toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/* ---------------- the edges ---------------- */

const ARROW = 7
function useArrowShape(): Shape {
  return useMemo(() => {
    const s = new Shape()
    s.moveTo(0, 0)
    s.lineTo(-ARROW * 1.5, ARROW * 0.6)
    s.lineTo(-ARROW * 1.5, -ARROW * 0.6)
    s.closePath()
    return s
  }, [])
}

function Edge({
  d,
  page,
  tone,
  dotted,
  faded,
  colours,
  shape,
}: {
  d: string
  page: { width: number; height: number }
  tone: EdgeTone
  dotted: boolean
  faded: boolean
  colours: Colours
  shape: Shape
}): ReactElement | null {
  const points = useMemo(() => sampleCubic(d).map(([x, y]): Pt => toWorld(page, x, y)), [d, page])
  if (points.length < 2) return null
  const colour = colours.of(toneColor(tone))
  const [ex, ey] = points[points.length - 1]
  const opacity = faded ? 0.15 : 1
  return (
    <group position={[0, 0, -1]}>
      <Line points={points.map(([x, y]): [number, number, number] => [x, y, 0])} color={colour} lineWidth={1.5} dashed={dotted} dashSize={1.5} gapSize={4} transparent opacity={opacity} />
      <mesh position={[ex, ey, 0]} rotation={[0, 0, endAngle(points)]}>
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial color={colour} transparent opacity={opacity} toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** The tree links and the cross links of a layout. While a box is hovered (`hot`) the edges that do not touch it fade. */
export function EdgeLayer({ layout, hot, colours }: { layout: Layout; hot: string; colours: Colours }): ReactElement {
  const shape = useArrowShape()
  const page = layout
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [layout, hot, colours, invalidate]) // a frame once the lines exist (see NodePlane)
  const fadedOf = (from: string, to: string): boolean => hot !== '' && from !== hot && to !== hot
  return (
    <>
      {layout.links.map((e) => (
        <Edge key={`t:${e.from}>${e.to}`} d={e.d} page={page} tone="org" dotted={false} faded={fadedOf(e.from, e.to)} colours={colours} shape={shape} />
      ))}
      {layout.edges.map((e) => {
        const look = edgeLook(e.kind, e.label)
        return <Edge key={e.id} d={e.d} page={page} tone={look.tone} dotted={look.dotted && !e.loop} faded={fadedOf(e.from, e.to)} colours={colours} shape={shape} />
      })}
    </>
  )
}

/* ---------------- the camera ---------------- */

/** Pan (drag), zoom (wheel, towards the pointer), Fit, and sliding a selected node into view. The picture is flat, so the camera does
 *  not orbit: it looks straight at the page and pans on its plane. Home (the whole drawing, at its natural size when it fits) is
 *  re-applied when the drawing or the viewport changes, until the person moves the camera; Fit applies it again. */
export function CameraRig({ layout, fitTick, selectedId }: { layout: Layout; fitTick: number; selectedId: string | null }): ReactElement {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const controls = useRef<ElementRef<typeof MapControls>>(null)
  const touched = useRef(false)

  const home = (): void => {
    const { distance } = fitView(layout, { w: size.width, h: size.height })
    camera.position.set(0, 0, distance)
    const c = controls.current
    if (c) {
      c.target.set(0, 0, 0)
      c.update()
    } else camera.lookAt(0, 0, 0)
    invalidate()
  }

  useLayoutEffect(() => {
    if (!touched.current) home()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.width, layout.height, size.width, size.height])

  const lastFit = useRef(fitTick)
  useLayoutEffect(() => {
    if (lastFit.current === fitTick) return
    lastFit.current = fitTick
    touched.current = false
    home()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTick])

  useEffect(() => {
    if (!selectedId) return
    const n = layout.nodes.find((x) => x.id === selectedId)
    if (!n) return
    const [cx, cy] = centreOf(layout, n)
    const { dx, dy } = revealShift(camera.position, { w: size.width, h: size.height }, { cx, cy, w: n.w, h: n.h }, REVEAL_MARGIN)
    if (dx === 0 && dy === 0) return
    touched.current = true
    camera.position.x += dx
    camera.position.y += dy
    controls.current?.target.set(camera.position.x, camera.position.y, 0)
    controls.current?.update()
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, layout])

  return (
    <MapControls
      ref={controls}
      makeDefault
      enableRotate={false}
      screenSpacePanning
      zoomToCursor
      enableDamping={false}
      minDistance={120}
      maxDistance={12000}
      onStart={() => {
        touched.current = true
      }}
    />
  )
}

/* ---------------- the whole picture ---------------- */

/** The boxes and edges of a layout and the camera: what both scenes put inside their <Canvas>. Hovering a box lights it and its
 *  neighbours and fades the rest; the find (`dim`) keeps its hits lit and dims their ancestors less than everything else. */
export function SceneBody({ stage, colours }: { stage: GraphStageProps; colours: Colours }): ReactElement {
  const { layout, selectedId, onActivate, marks, ring, unread, fresh, dim, fitTick } = stage
  const [hot, setHot] = useState('')
  const near = useMemo(() => {
    const s = new Set<string>()
    if (hot) {
      for (const e of [...layout.links, ...layout.edges]) {
        if (e.from === hot) s.add(e.to)
        if (e.to === hot) s.add(e.from)
      }
    }
    return s
  }, [hot, layout])
  const opacityOf = (id: string): number => {
    const found = dim ? (dim.hits.has(id) ? 1 : dim.ancestors.has(id) ? 0.7 : 0.22) : 1
    return hot && id !== hot && !near.has(id) ? Math.min(found, 0.4) : found
  }
  return (
    <>
      <EdgeLayer layout={layout} hot={hot} colours={colours} />
      {layout.nodes.map((n) => (
        <NodePlane
          key={n.id}
          node={n}
          page={layout}
          selected={n.id === selectedId}
          mark={marks?.[n.id]}
          current={ring === n.id}
          unread={unread?.has(n.id) ?? false}
          fresh={fresh.has(n.id)}
          opacity={opacityOf(n.id)}
          colours={colours}
          onActivate={onActivate}
          onHover={setHot}
        />
      ))}
      <CameraRig layout={layout} fitTick={fitTick} selectedId={selectedId} />
    </>
  )
}

/** The camera every scene starts with (the rig places it on mount). */
export const SCENE_CAMERA = { fov: FOV, near: 10, far: 100000, position: [0, 0, 1000] as [number, number, number] }
