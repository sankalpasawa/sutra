import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace } from 'three'
import type { Group, Mesh } from 'three'
import { useTheme } from '../lib/theme'
import { pointAt, sample } from '../screens/team/map/j2Map'
import type { Path, Pt, Scene, SEdge, SNode } from '../screens/team/map/j2Map'
import { glyphReach, labelLines, linesBox, paintGlyph, paintLines, paintPill, pillHit, pillSize, readMapPaint } from '../screens/team/map/j2Paint'
import type { MapPaint, PaintKey, TextLine } from '../screens/team/map/j2Paint'
import type { Viewport } from '../screens/team/map/viewport'

/** The Map in the J2 look (D713) as a Three.js scene: the layouts of screens/team/map/j2Map painted as the J2 prototype paints them. Each
 *  node is a plane whose texture is its J2 shape (j2Paint) and another for its words; each recorded line a drei Line with its arrowhead.
 *  Hover or select a node: the lines into it turn amber, the lines out of it purple, dots flow along them from producer to consumer (not
 *  with reduced motion), the rest fades. Between layouts every node glides from where it was (320 ms); a new one grows out of the node
 *  clicked. The camera follows the tab's Viewport (pan and zoom). Read only. Default export so the Map tab can React.lazy-split it. */

const SCALE = 3
const GLIDE_MS = 320
type V3 = [number, number, number]
const at = (p: Pt, z = 0): V3 => [p.x, -p.y, z]

interface Tex {
  tex: CanvasTexture
  w: number
  h: number
  /** the plane's centre, relative to the node (three coordinates) */
  cx: number
  cy: number
}

/** A texture painted over the node-local box [x0,x1] x [y0,y1] (y down). */
function texture(box: { x0: number; y0: number; x1: number; y1: number }, draw: (ctx: CanvasRenderingContext2D) => void): Tex | null {
  if (typeof document === 'undefined') return null
  const w = Math.max(2, box.x1 - box.x0)
  const h = Math.max(2, box.y1 - box.y0)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * SCALE)
  canvas.height = Math.ceil(h * SCALE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(SCALE, SCALE)
  ctx.translate(-box.x0, -box.y0)
  draw(ctx)
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  return { tex, w, h, cx: (box.x0 + box.x1) / 2, cy: -(box.y0 + box.y1) / 2 }
}

let measurer: CanvasRenderingContext2D | null = null
function measure(): CanvasRenderingContext2D | null {
  if (!measurer && typeof document !== 'undefined') measurer = document.createElement('canvas').getContext('2d')
  return measurer
}

function Plane({ t, opacity = 1, order }: { t: Tex; opacity?: number; order: number }): ReactElement {
  return (
    <mesh position={[t.cx, t.cy, 0]} renderOrder={order}>
      <planeGeometry args={[t.w, t.h]} />
      <meshBasicMaterial map={t.tex} transparent opacity={opacity} depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

const useDispose = (t: Tex | null): void => useEffect(() => () => t?.tex.dispose(), [t])

interface Motion {
  t0: number
  from: Map<string, Pt | null>
  grow: Set<string>
}

const NodeView = memo(function NodeView({
  n,
  P,
  dim,
  glow,
  motion,
  onOver,
  onOut,
  onPick,
}: {
  n: SNode
  P: MapPaint
  dim: boolean
  glow: '' | 'team' | 'found'
  motion: Motion
  onOver: (id: string) => void
  onOut: (id: string) => void
  onPick: (id: string) => void
}): ReactElement {
  const g = useRef<Group>(null)
  const reach = n.pill ? Math.max(pillSize(n.pill).w / 2, 24) + 6 : glyphReach(n)
  const glyph = useMemo(
    () =>
      texture({ x0: -reach, y0: -reach, x1: reach, y1: reach }, (ctx) => {
        if (glow) {
          ctx.shadowColor = glow === 'found' ? P.c.acts : P.glowTeam
          ctx.shadowBlur = glow === 'found' ? 11 : 10
        } else if (n.t !== 'sun' && n.t !== 'wf') {
          // a very soft shadow under each node, so it sits a little above the sky
          ctx.shadowColor = P.c.shadow
          ctx.shadowBlur = 4
          ctx.shadowOffsetY = 1
        }
        if (n.pill) paintPill(ctx, n, P)
        else paintGlyph(ctx, n, P)
      }),
    [n, P, glow, reach],
  )
  const lines: TextLine[] = useMemo(() => (n.pill ? [] : labelLines(n)), [n])
  const words = useMemo(() => {
    const m = measure()
    if (!lines.length || !m) return null
    return texture(linesBox(m, lines, P), (ctx) => paintLines(ctx, lines, P))
  }, [lines, P])
  useDispose(glyph)
  useDispose(words)
  const invalidate = useThree((s) => s.invalidate)
  const start = motion.from.get(n.k)
  const grow = motion.grow.has(n.k)
  useLayoutEffect(() => {
    if (!g.current) return
    if (!start) g.current.position.set(n.x, -n.y, 2)
    invalidate()
  }, [n.x, n.y, start, invalidate])
  useFrame(() => {
    const el = g.current
    if (!el || !start) return
    const t = Math.min(1, (performance.now() - motion.t0) / GLIDE_MS)
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    el.position.set(start.x + (n.x - start.x) * e, -(start.y + (n.y - start.y) * e), 2)
    const s = grow ? 0.3 + 0.7 * e : 1
    el.scale.set(s, s, 1)
    if (t < 1) invalidate()
  })
  const hitR = (n.t === 'sun' ? n.r + 8 : n.r || 8) + 7
  return (
    <group ref={g} position={start ? [start.x, -start.y, 2] : [n.x, -n.y, 2]}>
      {glyph && <Plane t={glyph} opacity={dim ? 0.2 : 1} order={4} />}
      {words && !dim && <Plane t={words} order={5} />}
      <mesh
        name={n.id}
        renderOrder={6}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          onOver(n.id)
        }}
        onPointerOut={() => onOut(n.id)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          if (e.delta > 4) return
          onPick(n.id)
        }}
      >
        {n.pill ? <planeGeometry args={pillHit(n.pill)} /> : <circleGeometry args={[hitR, 24]} />}
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  )
})

/* ----------------------------------------------------------------- lines ----------------------------------------------------------------- */

const DASH: Partial<Record<SEdge['cls'], [number, number]>> = {
  given: [4, 4],
  talk: [2, 4],
  acts: [5, 4],
  part: [1, 4],
  spoke: [3, 7],
}
function edgeColour(e: SEdge, P: MapPaint): string {
  const k: Partial<Record<SEdge['cls'], PaintKey>> = {
    makes: 'makes',
    reads: 'reads',
    acts: 'acts',
    part: 'file',
    spoke: 'spoke',
  }
  return P.c[k[e.cls] ?? 'edge']
}
function restOpacity(e: SEdge): number {
  if (e.weight === 'hidden') return 0
  if (e.weight === 'whisper') return 0.16
  if (e.weight === 'faint') return 0.42
  if (e.cls === 'given') return 0.7
  if (e.cls === 'part') return 0.75
  return 0.9
}

function Arrow({ pts, colour, w, opacity }: { pts: Pt[]; colour: string; w: number; opacity: number }): ReactElement | null {
  const geo = useMemo(() => {
    const a = pts[pts.length - 2]
    const b = pts[pts.length - 1]
    if (!a || !b) return null
    const ang = Math.atan2(-(b.y - a.y), b.x - a.x)
    const len = 5.2 * w
    const half = 2.3 * w
    const back = 0.15 * len
    const tx = b.x + Math.cos(ang) * back
    const ty = -b.y + Math.sin(ang) * back
    const bx = tx - Math.cos(ang) * len
    const by = ty - Math.sin(ang) * len
    const nx = -Math.sin(ang) * half
    const ny = Math.cos(ang) * half
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([tx, ty, 0, bx + nx, by + ny, 0, bx - nx, by - ny, 0], 3))
    return g
  }, [pts, w])
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  return (
    <mesh geometry={geo} renderOrder={2}>
      <meshBasicMaterial color={colour} transparent opacity={opacity} depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

type LineRef = { material: { dashOffset: number } } | null

/** How often the moving dashes step: about 12 frames a second, not one frame per display refresh (the canvas draws only on demand otherwise). */
export const DASH_STEP_MS = 80

/** J2's moving dashes on a spoke (the charter feeding a sun): the dash pattern walks toward the sun. It asks for a frame every DASH_STEP_MS, never while the
 *  page is hidden, and not at all with reduced motion; each frame moves the dashes by the time that passed. */
function SpokeLine({ pts, colour, opacity, w, reduce }: { pts: V3[]; colour: string; opacity: number; w: number; reduce: boolean }): ReactElement {
  const ref = useRef<LineRef>(null)
  const invalidate = useThree((s) => s.invalidate)
  const last = useRef(0)
  useEffect(() => {
    if (reduce) return
    const id = window.setInterval(() => {
      if (!document.hidden) invalidate()
    }, DASH_STEP_MS)
    return () => window.clearInterval(id)
  }, [reduce, invalidate])
  useFrame(() => {
    if (reduce || !ref.current) return
    const now = performance.now()
    const dt = last.current ? Math.min(0.25, (now - last.current) / 1000) : 0
    last.current = now
    ref.current.material.dashOffset -= dt * (20 / 1.4)
  })
  return (
    <Line
      ref={ref as never}
      points={pts}
      color={colour}
      lineWidth={w}

      dashed
      dashSize={3}
      gapSize={7}
      transparent
      opacity={opacity}
      depthTest={false}
      renderOrder={1}
    />
  )
}

/** A dot that runs along a lit line, producer to consumer, every 1.5 s. */
function FlowDot({ pts, colour }: { pts: Pt[]; colour: string }): ReactElement {
  const ref = useRef<Mesh>(null)
  const invalidate = useThree((s) => s.invalidate)
  const cum = useMemo(() => {
    const c = [0]
    for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
    return c
  }, [pts])
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const total = cum[cum.length - 1] || 1
    const d = ((performance.now() / 1500) % 1) * total
    let i = 1
    while (i < cum.length - 1 && cum[i] < d) i++
    const a = pts[i - 1]
    const b = pts[i]
    const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
    m.position.set(a.x + (b.x - a.x) * f, -(a.y + (b.y - a.y) * f), 0.5)
    invalidate()
  })
  return (
    <mesh ref={ref} renderOrder={3}>
      <circleGeometry args={[2.8, 16]} />
      <meshBasicMaterial color={colour} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

function EdgeView({ e, P, lit, reduce }: { e: SEdge; P: MapPaint; lit: string; reduce: boolean }): ReactElement {
  const pts = useMemo(() => sample(e.path), [e.path])
  const v3 = useMemo(() => pts.map((p) => at(p)), [pts])
  const into = lit !== '' && e.to === lit
  const out = lit !== '' && e.from === lit
  const on = into || out
  const colour = into ? P.c['flow-in'] : out ? P.c['flow-out'] : edgeColour(e, P)
  // while a node is lit every other line steps back: the background web (whisper, hidden) furthest, the rest a little less
  const opacity = on ? 1 : lit ? (e.weight === 'hidden' || e.weight === 'whisper' ? 0.1 : 0.2) : restOpacity(e)
  // line width in screen pixels; the arrowhead is drawn in drawing units, a little larger than the J2 marker
  const w = on ? 2.8 : 1.7
  const aw = on ? 2.6 : 1.6
  const dash = DASH[e.cls]
  return (
    <group>
      {e.cls === 'spoke' && !on ? (
        <SpokeLine pts={v3} colour={colour} opacity={opacity} w={w} reduce={reduce} />
      ) : (
        <Line
          points={v3}
          color={colour}
          lineWidth={w}

          dashed={dash !== undefined}
          dashSize={dash?.[0] ?? 1}
          gapSize={dash?.[1] ?? 0}
          transparent
          opacity={opacity}
          depthTest={false}
          renderOrder={1}
        />
      )}
      {opacity > 0 && <Arrow pts={pts} colour={colour} w={aw} opacity={opacity} />}
      {on && !reduce && <FlowDot pts={pts} colour={colour} />}
    </group>
  )
}

/** Where a line's words sit: its middle, a little above. */
const mid = (p: Path): Pt => {
  const m = pointAt(p, 0.5)
  return { x: m.x, y: m.y - 4 }
}

function EdgeLabel({ e, P, lit }: { e: SEdge; P: MapPaint; lit: string }): ReactElement | null {
  const on = lit !== '' && (e.from === lit || e.to === lit)
  const visible = on || (!lit && e.showLabel === true)
  const m = useMemo(() => mid(e.path), [e.path])
  const make = (colour: PaintKey): Tex | null => {
    const c = measure()
    if (!c) return null
    const l: TextLine[] = [{ text: e.label, cls: 'elab', x: 0, y: 0, anchor: 'center' }]
    return texture(linesBox(c, l, P), (ctx) => paintLines(ctx, l, P, { colour }))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a label repaints when its words or the theme change
  const rest = useMemo(() => make('muted'), [e.label, P])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hot = useMemo(() => make('ink'), [e.label, P])
  useDispose(rest)
  useDispose(hot)
  const t = on ? hot : rest
  if (!visible || !t) return null
  return (
    <group position={[m.x, -m.y, 1]}>
      <Plane t={t} order={3} />
    </group>
  )
}

/* ----------------------------------------------------------------- frame ----------------------------------------------------------------- */

function BandView({ y, label, w, P }: { y: number; label: string; w: number; P: MapPaint }): ReactElement {
  const t = useMemo(() => {
    const x = w / 2 + 40
    return texture({ x0: x - 260, y0: y + 2, x1: x + 2, y1: y + 20 }, (ctx) => {
      ctx.font = `400 11px ${P.font}`
      ;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.5px'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = P.c.muted
      ctx.fillText(label, x, y + 15)
    })
  }, [y, label, w, P])
  useDispose(t)
  return (
    <group>
      <Line points={[at({ x: -w / 2 - 40, y }), at({ x: w / 2 + 40, y })]} color={P.c.line} lineWidth={1} depthTest={false} renderOrder={0} />
      {t && <Plane t={t} order={0} />}
    </group>
  )
}

function RingView({ R, P }: { R: number; P: MapPaint }): ReactElement {
  const pts = useMemo(
    () =>
      Array.from({ length: 121 }, (_, i) =>
        at({
          x: R * Math.cos((i / 120) * Math.PI * 2),
          y: R * Math.sin((i / 120) * Math.PI * 2),
        }),
      ),
    [R],
  )
  return <Line points={pts} color={P.c.orbit} lineWidth={1.2} transparent opacity={0.2} depthTest={false} renderOrder={0} />
}

/** Keeps the orthographic camera on the Viewport: zoom k, and the drawing's origin at (x, y) on screen. */
function CameraSync({ viewport }: { viewport: Viewport }): null {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const apply = (): void => {
      const { x, y, k } = viewport.v
      camera.zoom = k
      camera.position.set((size.width / 2 - x) / k, -(size.height / 2 - y) / k, 10)
      camera.updateProjectionMatrix()
      invalidate()
    }
    apply()
    return viewport.listen(apply)
  }, [camera, size.width, size.height, viewport, invalidate])
  return null
}

function World({
  scene,
  P,
  lit,
  sel,
  found,
  from,
  reduce,
  onHover,
  onPick,
}: {
  scene: Scene
  P: MapPaint
  lit: string
  sel: string
  found: ReadonlySet<string>
  from: string
  reduce: boolean
  onHover: (id: string | null) => void
  onPick: (id: string) => void
}): ReactElement {
  const prev = useRef<Map<string, Pt>>(new Map())
  const [gliding, setGliding] = useState(false)
  // where every node of the new layout starts: where it was, or (a new one) where the clicked node was
  const motion = useMemo<Motion>(() => {
    const old = prev.current
    const fromMap = new Map<string, Pt | null>()
    const grow = new Set<string>()
    const moving = !reduce && old.size > 0
    for (const n of scene.nodes) {
      const st = old.get(n.k) ?? (from ? old.get(from) : undefined)
      fromMap.set(n.k, moving && st ? st : null)
      if (moving && st && !old.has(n.k)) grow.add(n.k)
    }
    prev.current = new Map(scene.nodes.map((n) => [n.k, { x: n.x, y: n.y }]))
    return { t0: performance.now(), from: fromMap, grow }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new layout starts a glide; `from` and `reduce` are read with it
  }, [scene])
  const moves = useMemo(
    () => [...motion.from.entries()].some(([k, p]) => p !== null && (p.x !== scene.at[k]?.x || p.y !== scene.at[k]?.y || motion.grow.has(k))),
    [motion, scene],
  )
  useEffect(() => {
    if (!moves) return
    setGliding(true)
    const t = window.setTimeout(() => setGliding(false), GLIDE_MS)
    return () => window.clearTimeout(t)
  }, [moves, motion])
  const over = (id: string): void => onHover(id)
  const out = (): void => onHover(null)
  const labelled = scene.edges.filter((e) => e.label && ((e.cls !== 'reads' && e.cls !== 'makes' && e.cls !== 'part') || e.showLabel))
  return (
    <group>
      {scene.bands.map((b) => (
        <BandView key={b.label} {...b} P={P} />
      ))}
      {scene.rings.map((R, i) => (
        <RingView key={`${i}-${R}`} R={R} P={P} />
      ))}
      {!gliding && scene.edges.map((e) => <EdgeView key={e.k} e={e} P={P} lit={lit} reduce={reduce} />)}
      {!gliding && labelled.map((e) => <EdgeLabel key={e.k} e={e} P={P} lit={lit} />)}
      {scene.nodes.map((n) => (
        <NodeView
          key={n.k}
          n={n}
          P={P}
          dim={n.dim === true}
          glow={found.has(n.id) ? 'found' : n.id === lit || n.id === sel ? 'team' : ''}
          motion={motion}
          onOver={over}
          onOut={out}
          onPick={onPick}
        />
      ))}
    </group>
  )
}

export default function J2MapScene({
  scene,
  viewport,
  sel,
  focusLit,
  found,
  from,
  reduce,
  label,
  onPick,
  onEmpty,
  onHoverChange,
}: {
  scene: Scene
  viewport: Viewport
  /** the selected (pinned) node */
  sel: string
  /** a node lit from outside the canvas (keyboard focus on its button) */
  focusLit: string
  found: ReadonlySet<string>
  /** the node a new layout grows out of */
  from: string
  reduce: boolean
  label: string
  onPick: (id: string) => void
  onEmpty: () => void
  onHoverChange?: (id: string | null) => void
}): ReactElement {
  const { effective } = useTheme()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read the tokens when the theme in force changes
  const P = useMemo(readMapPaint, [effective])
  const [hover, setHover] = useState<string | null>(null)
  const lit = hover ?? (focusLit || sel)
  useEffect(() => {
    onHoverChange?.(hover)
  }, [hover, onHoverChange])
  // a new layout keeps the hover while the hovered node is still drawn (a live run's map is read again every few seconds)
  useEffect(() => setHover((h) => (h && scene.at[h] ? h : null)), [scene])
  return (
    <div className="jmap-scene" role="img" aria-label={label} style={{ cursor: hover ? 'pointer' : undefined }}>
      <Canvas
        orthographic
        frameloop="demand"
        camera={{ position: [0, 0, 10], zoom: 1, near: 0.1, far: 100 }}
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true }}
        onPointerMissed={onEmpty}
      >
        <CameraSync viewport={viewport} />
        <World scene={scene} P={P} lit={lit} sel={sel} found={found} from={from} reduce={reduce} onHover={setHover} onPick={onPick} />
      </Canvas>
    </div>
  )
}
