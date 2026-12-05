import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Line, MapControls } from '@react-three/drei'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { useTheme } from '../lib/theme'
import { BOX, type GraphBox, type GraphLayout } from '../screens/project/projectGraph'

/** The project's step flow as a Three.js scene (react-three-fiber): steps are nodes, "comes after" and
 *  "shares files, so waits" are edges, drawn flat on an orthographic camera you can pan and zoom.
 *  Default export so StepGraph can React.lazy-split it (Three.js stays out of the flat screens). The
 *  colours are the design tokens read for the theme in force, so it follows the theme store. */

/** The CSS tokens the scene paints with (read from the document, so light and dark come from tokens.css). */
export interface StepPalette {
  surface: string
  line: string
  conflict: string
  ink: string
  muted: string
  blue: string
  blueBg: string
  green: string
  greenBg: string
  red: string
  redBg: string
}

const token = (style: CSSStyleDeclaration, name: string): string => style.getPropertyValue(name).trim()

/** The palette for the theme currently applied to the document. */
export function readPalette(): StepPalette {
  const s = getComputedStyle(document.documentElement)
  return {
    surface: token(s, '--surface-2'),
    line: token(s, '--line-2'),
    conflict: token(s, '--amber'),
    ink: token(s, '--ink'),
    muted: token(s, '--muted'),
    blue: token(s, '--blue'),
    blueBg: token(s, '--blue-bg'),
    green: token(s, '--green'),
    greenBg: token(s, '--green-bg'),
    red: token(s, '--red'),
    redBg: token(s, '--red-bg'),
  }
}

/** A step's fill and outline by state: working = blue, done = green, stopped = red, otherwise neutral. */
export function stateColors(state: string, p: StepPalette): { fill: string; stroke: string } {
  switch (state) {
    case 'running':
    case 'leased':
    case 'handing_off':
      return { fill: p.blueBg, stroke: p.blue }
    case 'done':
      return { fill: p.greenBg, stroke: p.green }
    case 'failed':
    case 'expired':
    case 'cancelled':
      return { fill: p.redBg, stroke: p.red }
    default:
      return { fill: p.surface, stroke: p.line }
  }
}

const SUPERSAMPLE = 3

/** One step's card (fill, outline, two text lines) painted onto a texture, as the flat drawing does. */
function cardTexture(box: GraphBox, p: StepPalette, family: string): CanvasTexture | null {
  const canvas = document.createElement('canvas')
  canvas.width = BOX.w * SUPERSAMPLE
  canvas.height = BOX.h * SUPERSAMPLE
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(SUPERSAMPLE, SUPERSAMPLE)
  const { fill, stroke } = stateColors(box.state, p)
  const r = 8
  ctx.beginPath()
  ctx.moveTo(r + 0.5, 0.5)
  ctx.arcTo(BOX.w - 0.5, 0.5, BOX.w - 0.5, BOX.h - 0.5, r)
  ctx.arcTo(BOX.w - 0.5, BOX.h - 0.5, 0.5, BOX.h - 0.5, r)
  ctx.arcTo(0.5, BOX.h - 0.5, 0.5, 0.5, r)
  ctx.arcTo(0.5, 0.5, BOX.w - 0.5, 0.5, r)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = stroke
  ctx.stroke()
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = p.ink
  ctx.font = `600 12px ${family}`
  ctx.fillText(box.short, 10, 18)
  ctx.fillStyle = p.muted
  ctx.font = `10.5px ${family}`
  ctx.fillText(box.stateLabel, 10, 34)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

function StepNode({
  box,
  palette,
  centre,
  onSelectStep,
}: {
  box: GraphBox
  palette: StepPalette
  centre: { w: number; h: number }
  onSelectStep?: (id: string) => void
}): ReactElement {
  const [hover, setHover] = useState(false)
  const texture = useMemo(
    () => cardTexture(box, palette, getComputedStyle(document.body).fontFamily || 'sans-serif'),
    [box, palette],
  )
  useEffect(() => () => texture?.dispose(), [texture])
  useEffect(() => {
    if (!hover || !onSelectStep) return
    document.body.style.cursor = 'pointer'
    return () => {
      document.body.style.cursor = 'default'
    }
  }, [hover, onSelectStep])
  return (
    <mesh
      name={box.id}
      position={[box.x + BOX.w / 2 - centre.w / 2, -(box.y + BOX.h / 2 - centre.h / 2), 0.1]}
      onPointerOver={(e) => {
        e.stopPropagation()
        setHover(true)
      }}
      onPointerOut={() => setHover(false)}
      onClick={(e) => {
        e.stopPropagation()
        onSelectStep?.(box.id)
      }}
    >
      <planeGeometry args={[BOX.w, BOX.h]} />
      <meshBasicMaterial map={texture} color={texture ? '#ffffff' : palette.surface} transparent toneMapped={false} />
    </mesh>
  )
}

/** Fits the camera to the drawing whenever the drawing or the box it sits in changes. */
function FitCamera({ width, height }: { width: number; height: number }): null {
  const size = useThree((s) => s.size)
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const pad = 24
    const zoom = Math.min((size.width - pad) / width, (size.height - pad) / height)
    camera.position.set(0, 0, 10)
    camera.zoom = Math.max(0.2, zoom)
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, invalidate, size.width, size.height, width, height])
  return null
}

/** Below this width the tall layout is used, as the flat drawing's CSS does. */
const NARROW = 720

function Scene({
  horizontal,
  vertical,
  palette,
  onSelectStep,
}: {
  horizontal: GraphLayout
  vertical: GraphLayout
  palette: StepPalette
  onSelectStep?: (id: string) => void
}): ReactElement {
  const width = useThree((s) => s.size.width)
  const layout = width <= NARROW ? vertical : horizontal
  const centre = { w: layout.width, h: layout.height }
  const at = (x: number, y: number): [number, number, number] => [x - centre.w / 2, -(y - centre.h / 2), 0]
  return (
    <group key={layout === vertical ? 'tall' : 'wide'}>
      <FitCamera width={layout.width} height={layout.height} />
      {layout.lines.map((l, i) => (
        <Line
          key={i}
          points={[at(l.x1, l.y1), at(l.x2, l.y2)]}
          color={l.conflict ? palette.conflict : palette.line}
          lineWidth={1.5}
          dashed={l.conflict}
          dashSize={4}
          gapSize={4}
        />
      ))}
      {layout.boxes.map((b) => (
        <StepNode key={b.id} box={b} palette={palette} centre={centre} onSelectStep={onSelectStep} />
      ))}
      <MapControls enableRotate={false} screenSpacePanning minZoom={0.2} maxZoom={4} />
    </group>
  )
}

export default function StepFlowScene({
  horizontal,
  vertical,
  label,
  onSelectStep,
}: {
  horizontal: GraphLayout
  vertical: GraphLayout
  label: string
  onSelectStep?: (id: string) => void
}): ReactElement {
  const { effective } = useTheme()  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read the tokens when the theme in force changes
  const palette = useMemo(readPalette, [effective])
  return (
    <div className="pw-scene" role="img" aria-label={label}>
      <Canvas
        orthographic
        frameloop="demand"
        camera={{ position: [0, 0, 10], zoom: 1, near: 0.1, far: 100 }}
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true }}
      >
        <Scene horizontal={horizontal} vertical={vertical} palette={palette} onSelectStep={onSelectStep} />
      </Canvas>
    </div>
  )
}
