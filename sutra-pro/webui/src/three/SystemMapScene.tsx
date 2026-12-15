import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line, MapControls } from '@react-three/drei'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { useReducedMotion } from 'framer-motion'
import { useTheme } from '../lib/theme'
import { colourResolver } from './scenePaint'
import type { MapLayout, Placed } from '../screens/team/map/mapLayout'
import type { SysEdgeKind, SysKind, Tone } from '../screens/team/map/systemMap'

/** The run's system map (D681) as a Three.js scene. Four kinds of card, each its own shape: an artifact is a document with a folded
 *  corner, a workflow a hexagon with a play mark, an agent a capsule with an avatar, a system function a chamfered card with a double
 *  edge and a diamond. Every recorded line has an arrowhead at its consumer. Hover or select a card: its lines light up and, unless the
 *  viewer prefers reduced motion, dashes flow along them from producer to consumer while the rest fades. Pan (drag) and zoom (wheel,
 *  pinch) on an orthographic camera; a selected card that is off screen is brought to the middle. Read only: a click selects, nothing
 *  else. Default export so the Map tab can React.lazy-split it. Colours are the design tokens of the theme in force. */

interface Paint {
  font: string
  surface: string
  surface2: string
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
    ink: v('--ink'),
    muted: v('--muted'),
    accent: v('--accent'),
    kind: { artifact: v('--blue'), workflow: v('--accent'), agent: v('--amber'), function: v('--ink-soft') },
    tone: { done: v('--green'), running: v('--blue'), waiting: v('--amber'), warn: v('--amber'), fault: v('--red'), planned: v('--muted-2'), idle: v('--muted-2') },
    edge: { input: v('--blue'), output: v('--accent'), reads: v('--muted'), runs: v('--amber'), acts: v('--ink-soft'), talks: v('--muted-2') },
  }
  c.dispose()
  return p
}

const SCALE = 3

function path(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
}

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

/** One card painted onto a texture: the outline says the kind, the dot and the second line say the status. */
function cardTexture(p: Placed, paint: Paint): CanvasTexture | null {
  const { w, h, node } = p
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * SCALE)
  canvas.height = Math.ceil(h * SCALE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(SCALE, SCALE)
  const kc = paint.kind[node.kind]
  ctx.lineWidth = 1.25
  let textX = 14
  let room = w - 26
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
    ctx.strokeStyle = kc
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(w - fold - 1, 1)
    ctx.lineTo(w - fold - 1, fold + 1)
    ctx.lineTo(w - 1, fold + 1)
    ctx.stroke()
    ctx.fillStyle = kc
    ctx.fillRect(1, 8, 3, h - 16)
    room = w - textX - 20
  } else if (node.kind === 'workflow') {
    const k = h / 2 - 4
    path(ctx, [[k + 1, 1], [w - k - 1, 1], [w - 1, h / 2], [w - k - 1, h - 1], [k + 1, h - 1], [1, h / 2]])
    ctx.fillStyle = paint.surface2
    ctx.fill()
    ctx.strokeStyle = kc
    ctx.stroke()
    ctx.fillStyle = kc
    path(ctx, [[k + 2, h / 2 - 6], [k + 12, h / 2], [k + 2, h / 2 + 6]])
    ctx.fill()
    textX = k + 18
    room = w - textX - k
  } else if (node.kind === 'agent') {
    roundRect(ctx, 1, 1, w - 2, h - 2, (h - 2) / 2)
    ctx.fillStyle = paint.surface
    ctx.fill()
    ctx.strokeStyle = kc
    ctx.stroke()
    const r = h / 2 - 6
    ctx.beginPath()
    ctx.arc(6 + r, h / 2, r, 0, Math.PI * 2)
    ctx.fillStyle = kc
    ctx.fill()
    ctx.fillStyle = paint.surface
    ctx.font = `700 10px ${paint.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(initials(node.label), 6 + r, h / 2 + 0.5)
    ctx.textAlign = 'left'
    textX = 6 + 2 * r + 8
    room = w - textX - 16
  } else {
    const c = 9
    const chamfer = (i: number): Array<[number, number]> => [
      [c + i, i], [w - c - i, i], [w - i, c + i], [w - i, h - c - i], [w - c - i, h - i], [c + i, h - i], [i, h - c - i], [i, c + i],
    ]
    path(ctx, chamfer(1))
    ctx.fillStyle = paint.surface2
    ctx.fill()
    ctx.strokeStyle = kc
    ctx.lineWidth = 1.5
    ctx.stroke()
    path(ctx, chamfer(4))
    ctx.lineWidth = 0.75
    ctx.stroke()
    const d = 11
    const gx = 12 + d
    path(ctx, [[gx, h / 2 - d], [gx + d, h / 2], [gx, h / 2 + d], [gx - d, h / 2]])
    ctx.fillStyle = kc
    ctx.fill()
    ctx.fillStyle = paint.surface2
    ctx.font = `700 10px ${paint.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(node.label[0]?.toUpperCase() ?? '?', gx, h / 2 + 0.5)
    ctx.textAlign = 'left'
    textX = gx + d + 8
    room = w - textX - 12
  }
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = paint.ink
  ctx.font = `600 12px ${paint.font}`
  ctx.fillText(fitText(ctx, node.label, room), textX, h / 2 - 3)
  ctx.fillStyle = paint.tone[node.tone]
  const dotY = h / 2 + 11
  ctx.beginPath()
  ctx.arc(textX + 3, dotY - 3.5, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = paint.muted
  ctx.font = `10.5px ${paint.font}`
  ctx.fillText(fitText(ctx, `${node.role} · ${node.statusText}`, room - 10), textX + 10, dotY)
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
          <planeGeometry args={[p.w + 12, p.h + 12]} />
          <meshBasicMaterial color={paint.accent} transparent opacity={0.3} toneMapped={false} />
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
        <meshBasicMaterial map={texture} color={texture ? '#ffffff' : paint.surface} transparent opacity={dim ? 0.16 : 1} toneMapped={false} />
      </mesh>
    </group>
  )
}

/** Dashes that flow along a lit line, producer to consumer (LineMaterial shows a dash where (distance + dashOffset) mod period < dash, so a
 *  falling offset moves the dashes toward the line's end). Asks for frames only while it is on screen. */
function FlowPulse({ points, colour }: { points: Vec[]; colour: string }): ReactElement {
  const ref = useRef<{ material: { dashOffset: number } } | null>(null)
  const invalidate = useThree((s) => s.invalidate)
  useFrame((_, dt) => {
    if (ref.current) ref.current.material.dashOffset -= dt * 40
    invalidate()
  })
  return <Line ref={ref as never} points={points} color={colour} lineWidth={3.2} dashed dashSize={6} gapSize={14} transparent opacity={0.95} />
}

/** How each layout opens. Network: the whole system, centred (the functions' core sits over the middle of the work), unless that is too
 *  small to read; then at the readable floor, still centred. Flow: at a zoom where a card's words read well, at the start of the flow (top
 *  left), panned from there. */
export const OPENING: Record<'network' | 'flow', { floor: number; anchor: 'centre' | 'start' }> = {
  network: { floor: 0.45, anchor: 'centre' },
  flow: { floor: 0.8, anchor: 'start' },
}

/** Where the camera looks and how far it zooms, for a drawing of `width` x `height` (centred on 0,0) in a view of `vw` x `vh`. `all`
 *  (the Fit all button) shows the whole drawing however small; otherwise the drawing opens at no less than `floor`, at its centre or its
 *  top left (`anchor`). */
export function framing(
  width: number,
  height: number,
  vw: number,
  vh: number,
  all: boolean,
  { floor, anchor }: { floor: number; anchor: 'centre' | 'start' } = OPENING.flow,
): { x: number; y: number; zoom: number } {
  const pad = 48
  const whole = Math.min(1.4, Math.max(0.1, Math.min((vw - pad) / Math.max(1, width), (vh - pad) / Math.max(1, height))))
  if (all || whole >= floor) return { x: 0, y: 0, zoom: whole }
  if (anchor === 'centre') return { x: 0, y: 0, zoom: floor }
  const seeW = (vw - pad) / floor
  const seeH = (vh - pad) / floor
  return { x: seeW < width ? -width / 2 + seeW / 2 : 0, y: seeH < height ? height / 2 - seeH / 2 : 0, zoom: floor }
}

type Controls = { target?: { x: number; y: number; set: (x: number, y: number, z: number) => void }; update?: () => void } | null

/** Frames the drawing when the drawing or its box changes (readable, from the start of the flow) and when `fitKey` changes (the Fit
 *  button: all of it). The controls' target moves with the camera, so panning and zooming carry on from there. */
function FitCamera({ width, height, fitKey, mode }: { width: number; height: number; fitKey: number; mode: 'network' | 'flow' }): null {
  const size = useThree((s) => s.size)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as Controls
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const f = framing(width, height, size.width, size.height, fitKey > 0, OPENING[mode])
    camera.position.set(f.x, f.y, 10)
    camera.zoom = f.zoom
    camera.updateProjectionMatrix()
    controls?.target?.set(f.x, f.y, 0)
    controls?.update?.()
    invalidate()
  }, [camera, controls, invalidate, size.width, size.height, width, height, fitKey, mode])
  return null
}

/** Brings the selected card to the middle when it is outside the middle of the view: a short glide, or a jump with reduced motion. */
function CentreOn({ goal, reduce }: { goal: [number, number] | null; reduce: boolean }): null {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as unknown as Controls
  const invalidate = useThree((s) => s.invalidate)
  const glide = useRef<{ from: [number, number]; to: [number, number]; t: number } | null>(null)
  const gx = goal?.[0]
  const gy = goal?.[1]
  useEffect(() => {
    if (gx === undefined || gy === undefined) return
    const halfW = (size.width / 2 / camera.zoom) * 0.7
    const halfH = (size.height / 2 / camera.zoom) * 0.7
    if (Math.abs(gx - camera.position.x) < halfW && Math.abs(gy - camera.position.y) < halfH) return
    if (reduce) {
      camera.position.set(gx, gy, 10)
      controls?.target?.set(gx, gy, 0)
      controls?.update?.()
      invalidate()
      return
    }
    glide.current = { from: [camera.position.x, camera.position.y], to: [gx, gy], t: 0 }
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new goal starts a glide
  }, [gx, gy])
  useFrame((_, dt) => {
    const g = glide.current
    if (!g) return
    g.t = Math.min(1, g.t + dt / 0.35)
    const e = 1 - (1 - g.t) ** 3
    const x = g.from[0] + (g.to[0] - g.from[0]) * e
    const y = g.from[1] + (g.to[1] - g.from[1]) * e
    camera.position.set(x, y, 10)
    controls?.target?.set(x, y, 0)
    controls?.update?.()
    if (g.t >= 1) glide.current = null
    invalidate()
  })
  return null
}

function Scene({
  layout,
  paint,
  selected,
  fitKey,
  mode,
  reduce,
  onSelect,
}: {
  layout: MapLayout
  paint: Paint
  selected: string | null
  fitKey: number
  mode: 'network' | 'flow'
  reduce: boolean
  onSelect: (id: string | null) => void
}): ReactElement {
  const [hover, setHover] = useState<string | null>(null)
  const lit = hover ?? selected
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
  const sel = selected ? layout.placed.find((p) => p.node.id === selected) : undefined
  const goal: [number, number] | null = sel ? [sel.x - cx, -(sel.y - cy)] : null
  useEffect(() => () => void (document.body.style.cursor = 'default'), [])
  return (
    <group>
      <FitCamera width={layout.width} height={layout.height} fitKey={fitKey} mode={mode} />
      <CentreOn goal={goal} reduce={reduce} />
      {layout.routed.map((r) => {
        const on = lit !== null && (r.edge.from === lit || r.edge.to === lit)
        const faded = lit !== null && !on
        const pts = r.points.map(([x, y]) => at(x, y, on ? 0.1 : 0))
        const [x1, y1] = r.points[r.points.length - 2]
        const [x2, y2] = r.points[r.points.length - 1]
        const ang = Math.atan2(-(y2 - y1), x2 - x1)
        const tip = at(x2, y2, 0.15)
        const wing = (d: number): Vec => [tip[0] - 9 * Math.cos(ang + d), tip[1] - 9 * Math.sin(ang + d), 0.15]
        const colour = paint.edge[r.edge.kind]
        const dashed = r.edge.kind === 'reads' || r.edge.kind === 'acts' || r.edge.kind === 'talks'
        const opacity = faded ? 0.06 : on ? 1 : 0.5
        return (
          <group key={r.edge.id}>
            <Line points={pts} color={colour} lineWidth={on ? 2 : 1.3} dashed={dashed} dashSize={r.edge.kind === 'talks' ? 2 : 5} gapSize={4} transparent opacity={on && !reduce ? 0.35 : opacity} />
            {on && !reduce && <FlowPulse points={pts} colour={colour} />}
            <Line points={[wing(0.42), tip, wing(-0.42)]} color={colour} lineWidth={on ? 2.4 : 1.5} transparent opacity={opacity} />
          </group>
        )
      })}
      {layout.placed.map((p) => (
        <Card key={p.node.id} p={p} paint={paint} at={at} dim={near !== null && !near.has(p.node.id)} selected={p.node.id === selected} onSelect={onSelect} onHover={setHover} />
      ))}
      <MapControls makeDefault enableRotate={false} screenSpacePanning minZoom={0.1} maxZoom={4} />
    </group>
  )
}

export default function SystemMapScene({
  layout,
  selected,
  fitKey,
  mode = 'network',
  label,
  onSelect,
}: {
  layout: MapLayout
  selected: string | null
  fitKey: number
  mode?: 'network' | 'flow'
  label: string
  onSelect: (id: string | null) => void
}): ReactElement {
  const { effective } = useTheme() // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read the tokens when the theme in force changes
  const paint = useMemo(readPaint, [effective])
  const reduce = useReducedMotion() ?? false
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
        <Scene layout={layout} paint={paint} selected={selected} fitKey={fitKey} mode={mode} reduce={reduce} onSelect={onSelect} />
      </Canvas>
    </div>
  )
}
