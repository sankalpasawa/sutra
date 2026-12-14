import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Line, MapControls } from '@react-three/drei'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { useTheme } from '../lib/theme'
import { colourResolver } from './scenePaint'
import type { MapLayout, Placed, SysEdgeKind, SysKind, Tone } from '../screens/team/map/systemMap'

/** The run's system map (D638) as a Three.js scene: artifacts, workflows and agents as cards of three shapes, the recorded lines between them
 *  with an arrowhead at the consumer, flat on an orthographic camera you pan (drag) and zoom (wheel, pinch). Read only: a click selects a
 *  card, nothing else. Static: nothing moves on its own, so it needs no reduced-motion variant. Default export so the Map tab can
 *  React.lazy-split it. Colours are the design tokens of the theme in force. */

interface Paint {
  font: string
  surface: string
  surface2: string
  line: string
  ink: string
  muted: string
  accent: string
  kind: Record<SysKind, string>
  tone: Record<Tone, string>
  edge: Record<SysEdgeKind, string>
}

function readPaint(): Paint {
  const c = colourResolver()
  const v = (name: string): string => c.of(`var(${name})`) || c.of('currentColor')
  const p: Paint = {
    font: c.font,
    surface: v('--surface'),
    surface2: v('--surface-2'),
    line: v('--line-2'),
    ink: v('--ink'),
    muted: v('--muted'),
    accent: v('--accent'),
    kind: { artifact: v('--blue'), workflow: v('--accent'), agent: v('--amber') },
    tone: { done: v('--green'), running: v('--blue'), waiting: v('--amber'), warn: v('--amber'), fault: v('--red'), planned: v('--muted-2'), idle: v('--muted-2') },
    edge: { input: v('--blue'), output: v('--accent'), reads: v('--muted'), runs: v('--amber'), acts: v('--muted'), talks: v('--muted-2') },
  }
  c.dispose()
  return p
}

const SCALE = 3

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** `text` cut with an ellipsis to fit `max` pixels in the context's current font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

const initials = (label: string): string =>
  label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?'

/** One card painted onto a texture: the shape says the kind (a document with a folded corner, a pill, a card with an avatar), the dot and
 *  the second line say the status. */
function cardTexture(p: Placed, paint: Paint): CanvasTexture | null {
  const { w, h, node } = p
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * SCALE)
  canvas.height = Math.ceil(h * SCALE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(SCALE, SCALE)
  const kindColour = paint.kind[node.kind]
  ctx.lineWidth = 1.25
  let textX = 14
  if (node.kind === 'artifact') {
    const fold = 14
    ctx.beginPath()
    ctx.moveTo(1, 4)
    ctx.arcTo(1, 1, 4, 1, 3)
    ctx.lineTo(w - fold - 1, 1)
    ctx.lineTo(w - 1, fold + 1)
    ctx.lineTo(w - 1, h - 4)
    ctx.arcTo(w - 1, h - 1, w - 4, h - 1, 3)
    ctx.lineTo(4, h - 1)
    ctx.arcTo(1, h - 1, 1, h - 4, 3)
    ctx.closePath()
    ctx.fillStyle = paint.surface
    ctx.fill()
    ctx.strokeStyle = kindColour
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(w - fold - 1, 1)
    ctx.lineTo(w - fold - 1, fold + 1)
    ctx.lineTo(w - 1, fold + 1)
    ctx.stroke()
    ctx.fillStyle = kindColour
    ctx.fillRect(1, 8, 3, h - 16)
  } else if (node.kind === 'workflow') {
    roundRect(ctx, 1, 1, w - 2, h - 2, (h - 2) / 2)
    ctx.fillStyle = paint.surface2
    ctx.fill()
    ctx.strokeStyle = kindColour
    ctx.stroke()
    textX = 22
  } else {
    roundRect(ctx, 1, 1, w - 2, h - 2, 10)
    ctx.fillStyle = paint.surface
    ctx.fill()
    ctx.strokeStyle = kindColour
    ctx.stroke()
    const r = 14
    ctx.beginPath()
    ctx.arc(10 + r, h / 2, r, 0, Math.PI * 2)
    ctx.fillStyle = kindColour
    ctx.fill()
    ctx.fillStyle = paint.surface
    ctx.font = `700 10px ${paint.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(initials(node.label), 10 + r, h / 2 + 0.5)
    ctx.textAlign = 'left'
    textX = 10 + 2 * r + 8
  }
  const room = w - textX - 12
  ctx.textBaseline = 'alphabetic'
  const twoLines = node.kind !== 'workflow'
  ctx.fillStyle = paint.ink
  ctx.font = `600 12px ${paint.font}`
  ctx.fillText(fitText(ctx, node.label, node.kind === 'artifact' ? room - 8 : room), textX, twoLines ? h / 2 - 3 : h / 2 - 1)
  ctx.fillStyle = paint.tone[node.tone]
  const dotY = h / 2 + 11
  ctx.beginPath()
  ctx.arc(textX + 3, dotY - 3.5, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = paint.muted
  ctx.font = `10.5px ${paint.font}`
  const sub = `${node.role} · ${node.statusText}`
  ctx.fillText(fitText(ctx, sub, room - 10), textX + 10, dotY)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

type Vec = [number, number, number]

function Card({
  p,
  paint,
  at,
  dim,
  selected,
  onSelect,
  onHover,
}: {
  p: Placed
  paint: Paint
  at: (x: number, y: number, z?: number) => Vec
  dim: boolean
  selected: boolean
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
}): ReactElement {
  const texture = useMemo(() => cardTexture(p, paint), [p, paint])
  useEffect(() => () => texture?.dispose(), [texture])
  return (
    <group position={at(p.x, p.y, 0.2)}>
      {selected && (
        <mesh position={[0, 0, -0.05]}>
          <planeGeometry args={[p.w + 10, p.h + 10]} />
          <meshBasicMaterial color={paint.accent} transparent opacity={0.35} toneMapped={false} />
        </mesh>
      )}
      <mesh
        name={p.node.id}
        onPointerOver={(e) => {
          e.stopPropagation()
          onHover(p.node.id)
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          onHover(null)
          document.body.style.cursor = 'default'
        }}
        onClick={(e) => {
          e.stopPropagation()
          onSelect(p.node.id)
        }}
      >
        <planeGeometry args={[p.w, p.h]} />
        <meshBasicMaterial map={texture} color={texture ? '#ffffff' : paint.surface} transparent opacity={dim ? 0.2 : 1} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** Fits the camera to the drawing when the drawing, its box, or `fitKey` (the Fit button) changes. */
function FitCamera({ width, height, fitKey }: { width: number; height: number; fitKey: number }): null {
  const size = useThree((s) => s.size)
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const pad = 48
    const zoom = Math.min((size.width - pad) / Math.max(1, width), (size.height - pad) / Math.max(1, height))
    camera.position.set(0, 0, 10)
    camera.zoom = Math.min(1.4, Math.max(0.15, zoom))
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, invalidate, size.width, size.height, width, height, fitKey])
  return null
}

function Scene({
  layout,
  paint,
  focus,
  selected,
  fitKey,
  onSelect,
}: {
  layout: MapLayout
  paint: Paint
  focus: string | null
  selected: string | null
  fitKey: number
  onSelect: (id: string | null) => void
}): ReactElement {
  const [hover, setHover] = useState<string | null>(null)
  const lit = hover ?? focus
  const cx = layout.minX + layout.width / 2
  const cy = layout.minY + layout.height / 2
  const at = (x: number, y: number, z = 0): Vec => [x - cx, -(y - cy), z]
  const near = useMemo(() => {
    if (!lit) return null
    const s = new Set([lit])
    for (const r of layout.routed) {
      if (r.edge.from === lit) s.add(r.edge.to)
      if (r.edge.to === lit) s.add(r.edge.from)
    }
    return s
  }, [lit, layout])
  useEffect(() => () => void (document.body.style.cursor = 'default'), [])
  return (
    <group>
      <FitCamera width={layout.width} height={layout.height} fitKey={fitKey} />
      {layout.routed.map((r) => {
        const on = lit !== null && (r.edge.from === lit || r.edge.to === lit)
        const faded = lit !== null && !on
        const pts = r.points.map(([x, y]) => at(x, y, on ? 0.1 : 0))
        const [x1, y1] = r.points[r.points.length - 2]
        const [x2, y2] = r.points[r.points.length - 1]
        const ang = Math.atan2(-(y2 - y1), x2 - x1)
        const tip = at(x2, y2, 0.15)
        const wing = (d: number): Vec => [tip[0] - 8 * Math.cos(ang + d), tip[1] - 8 * Math.sin(ang + d), 0.15]
        const colour = paint.edge[r.edge.kind]
        const dashed = r.edge.kind === 'reads' || r.edge.kind === 'acts' || r.edge.kind === 'talks'
        const opacity = faded ? 0.08 : on ? 1 : 0.55
        return (
          <group key={r.edge.id}>
            <Line points={pts} color={colour} lineWidth={on ? 2.4 : 1.3} dashed={dashed} dashSize={r.edge.kind === 'talks' ? 2 : 5} gapSize={4} transparent opacity={opacity} />
            <Line points={[wing(0.45), tip, wing(-0.45)]} color={colour} lineWidth={on ? 2.4 : 1.5} transparent opacity={opacity} />
          </group>
        )
      })}
      {layout.placed.map((p) => (
        <Card key={p.node.id} p={p} paint={paint} at={at} dim={near !== null && !near.has(p.node.id)} selected={p.node.id === selected} onSelect={onSelect} onHover={setHover} />
      ))}
      <MapControls enableRotate={false} screenSpacePanning minZoom={0.1} maxZoom={4} />
    </group>
  )
}

export default function SystemMapScene({
  layout,
  selected,
  fitKey,
  label,
  onSelect,
}: {
  layout: MapLayout
  selected: string | null
  fitKey: number
  label: string
  onSelect: (id: string | null) => void
}): ReactElement {
  const { effective } = useTheme() // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read the tokens when the theme in force changes
  const paint = useMemo(readPaint, [effective])
  return (
    <div className="smap-scene" role="img" aria-label={label}>
      <Canvas
        orthographic
        frameloop="demand"
        camera={{ position: [0, 0, 10], zoom: 1, near: 0.1, far: 100 }}
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true }}
        onPointerMissed={() => onSelect(null)}
      >
        <Scene layout={layout} paint={paint} focus={selected} selected={selected} fitKey={fitKey} onSelect={onSelect} />
      </Canvas>
    </div>
  )
}
