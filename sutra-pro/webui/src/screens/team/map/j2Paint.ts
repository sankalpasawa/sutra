/* How a node of the Map (D713) is painted: the J2 shapes on a 2D canvas, the same strokes the J2 prototype draws. The Three.js scene puts
 * each painting on a plane; the legend paints the same shapes on small canvases. Colour means status only. Colours are the --map-* tokens
 * of the theme in force (tokens.css), resolved when the theme changes. No Three.js here. */
import { colourResolver } from '../../../three/scenePaint'
import { tone, wrap } from './j2Map'
import type { FnKey, SNode } from './j2Map'

const KEYS = [
  'sky0',
  'sky1',
  'halo',
  'star',
  'orbit',
  'spoke',
  'sun',
  'sun-ink',
  'file',
  'file-ink',
  'wf',
  'wf-core',
  'doc',
  'doc-fill',
  'lit',
  'lit-fill',
  'lit-ink',
  'team',
  'edge',
  'ok',
  'warn',
  'bad',
  'flow-in',
  'flow-out',
  'reads',
  'makes',
  'acts',
  'fn-identity',
  'fn-adaptation',
  'fn-priority',
  'fn-coordination',
  'fn-audit',
  'node',
  'ink',
  'muted',
  'on',
  'line',
  'shadow',
] as const
export type PaintKey = (typeof KEYS)[number]
export interface MapPaint {
  c: Record<PaintKey, string>
  /** a status fill: filed/done green, done unchecked red, on the node colour */
  okFill: string
  badFill: string
  glowTeam: string
  font: string
}

export function readMapPaint(): MapPaint {
  const r = colourResolver()
  const c = {} as Record<PaintKey, string>
  for (const k of KEYS) c[k] = r.of(`var(--map-${k})`) || r.of('currentColor')
  const p: MapPaint = {
    c,
    okFill: r.of('color-mix(in srgb, var(--map-ok) 16%, var(--map-node))') || c.node,
    badFill: r.of('color-mix(in srgb, var(--map-bad) 30%, var(--map-node))') || c.node,
    glowTeam: r.of('color-mix(in srgb, var(--map-team) 85%, transparent)') || c.team,
    font: r.font,
  }
  r.dispose()
  return p
}

export const fnColour = (P: MapPaint, k: FnKey | undefined): string => (k ? P.c[`fn-${k}`] : P.c.acts)

/** A status as stroke, width, fill and dash (J2 look()). */
export function look(st: string, P: MapPaint): { stroke: string; width: number; fill: string; dash: number[] } {
  const strong = st === 'fault' || st === 'waiting' || st === 'waiting_on_you' || st === 'done_unchecked'
  const stroke =
    st === 'fault' || st === 'failed'
      ? P.c.bad
      : st === 'waiting' || st === 'waiting_on_you' || st === 'done_unchecked'
        ? P.c.warn
        : st === 'filed' || st === 'done'
          ? P.c.ok
          : st === 'not_made' || st === 'idle' || st === 'registered'
            ? P.c.edge
            : P.c.muted
  const fill = st === 'filed' || st === 'done' ? P.okFill : st === 'done_unchecked' ? P.badFill : st === 'not_made' || st === 'registered' ? '' : P.c.node
  const dash = st === 'left_open' ? [6, 4] : st === 'done_unchecked' ? [2, 2.5] : st === 'not_made' || st === 'registered' ? [3, 3] : []
  return { stroke, width: strong ? 3.2 : 2, fill, dash }
}

type Ctx = CanvasRenderingContext2D
export type Glyph = Pick<SNode, 't' | 'r' | 'status' | 'nw' | 'fn'> & {
  label?: string
}

function ringAt(ctx: Ctx, r: number, st: string, P: MapPaint, stroke?: string): void {
  const l = look(st, P)
  if (st === 'running') {
    ctx.beginPath()
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2)
    ctx.strokeStyle = stroke ?? l.stroke
    ctx.lineWidth = 1.5
    ctx.setLineDash([])
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  if (l.fill) {
    ctx.fillStyle = l.fill
    ctx.fill()
  }
  ctx.strokeStyle = stroke ?? l.stroke
  ctx.lineWidth = l.width
  ctx.setLineDash(l.dash)
  ctx.stroke()
  ctx.setLineDash([])
}
function badge(ctx: Ctx, st: string, x: number, y: number, P: MapPaint): void {
  if (st !== 'fault' && st !== 'waiting' && st !== 'waiting_on_you') return
  ctx.beginPath()
  ctx.arc(x, y, 7.5, 0, Math.PI * 2)
  ctx.fillStyle = st === 'fault' ? P.c.bad : P.c.warn
  ctx.fill()
  ctx.fillStyle = P.c.on
  ctx.font = `800 11px ${P.font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(st === 'fault' ? '!' : '?', x, y + 0.5)
}
function letter(ctx: Ctx, t: string, colour: string, P: MapPaint, size = 11, weight = 700): void {
  ctx.fillStyle = colour
  ctx.font = `${weight} ${size}px ${P.font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(t, 0, 0.5)
}
const dot = (ctx: Ctx, x: number, y: number, r: number, colour: string, alpha = 1): void => {
  ctx.globalAlpha = alpha
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = colour
  ctx.fill()
  ctx.globalAlpha = 1
}

/** How far from its centre a node's shape reaches (its glow, rings and badge included). */
export function glyphReach(g: Glyph): number {
  if (g.t === 'sun') return g.r * 2.6 + 2
  if (g.t === 'wf') return g.r * 2 + 2
  return (g.r || 8) + 13
}

/** Paint one node's shape centred on (0,0). `lit`: an input artifact whose readers are lit (J2's amber document). */
export function paintGlyph(ctx: Ctx, g: Glyph, P: MapPaint, lit = false): void {
  const st = g.status
  const r = g.r || 8
  ctx.lineJoin = 'round'
  if (g.t === 'charter') {
    ringAt(ctx, r, st, P)
    dot(ctx, 0, 0, 3.2, P.c.ink, 0.7)
  } else if (g.t === 'team') {
    ringAt(ctx, r, st, P)
    const k = Math.max(3, Math.min(9, g.nw || 3))
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / k
      const d = k > 6 ? r * 0.55 : r * 0.45
      dot(ctx, Math.cos(a) * d, Math.sin(a) * d, k > 6 ? 1.6 : 2, P.c.team)
    }
    badge(ctx, st, r * 0.8, -r * 0.8, P)
  } else if (g.t === 'artifact') {
    const l = look(st, P)
    const s = r * 1.72
    const rr = r * 0.3
    ctx.beginPath()
    ctx.roundRect(-s / 2, -s / 2, s, s, rr)
    if (l.fill) {
      ctx.fillStyle = l.fill
      ctx.fill()
    }
    ctx.strokeStyle = l.stroke
    ctx.lineWidth = l.width
    ctx.setLineDash(l.dash)
    ctx.stroke()
    ctx.setLineDash([])
    badge(ctx, st, r * 0.9, -r * 0.9, P)
  } else if (g.t === 'fn') {
    const colour = fnColour(P, g.fn)
    ringAt(ctx, r, st === 'idle' ? 'x' : st, P, colour)
    letter(ctx, (g.label ?? '?')[0]?.toUpperCase() ?? '?', colour, P)
    badge(ctx, st, r * 0.8, -r * 0.8, P)
  } else if (g.t === 'you') {
    ringAt(ctx, r, st === 'idle' ? 'x' : st, P)
    dot(ctx, 0, 0, 3.2, P.c.ink)
    badge(ctx, st, r * 0.8, -r * 0.8, P)
  } else if (g.t === 'sun') {
    dot(ctx, 0, 0, r * 2.6, P.c.sun, 0.14)
    dot(ctx, 0, 0, r * 1.7, P.c.sun, 0.14)
    dot(ctx, 0, 0, r, P.c.sun)
    badge(ctx, st, r, -r, P)
  } else if (g.t === 'wf') {
    const planned = st === 'registered' || st === 'not_made'
    const t = tone(st)
    const colour = t === 'warn' ? P.c.warn : t === 'bad' ? P.c.bad : P.c.wf
    if (planned) {
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.strokeStyle = P.c.muted
      ctx.lineWidth = 1.7
      ctx.setLineDash([2, 2])
      ctx.stroke()
      ctx.setLineDash([])
    } else {
      dot(ctx, 0, 0, r * 2, colour, 0.15)
      dot(ctx, 0, 0, r, t === 'warn' || t === 'bad' ? colour : P.c['wf-core'])
    }
  } else if (g.t === 'file') {
    ctx.beginPath()
    ctx.moveTo(0, -6)
    ctx.lineTo(6, 0)
    ctx.lineTo(0, 6)
    ctx.lineTo(-6, 0)
    ctx.closePath()
    ctx.fillStyle = P.c.file
    ctx.fill()
  } else if (g.t === 'input') {
    ctx.beginPath()
    ctx.moveTo(-7, -9)
    ctx.lineTo(2, -9)
    ctx.lineTo(7, -4)
    ctx.lineTo(7, 9)
    ctx.lineTo(-7, 9)
    ctx.closePath()
    ctx.fillStyle = lit ? P.c['lit-fill'] : P.c['doc-fill']
    ctx.fill()
    ctx.strokeStyle = lit ? P.c.lit : P.c.doc
    ctx.lineWidth = 1.9
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(2, -9)
    ctx.lineTo(2, -4)
    ctx.lineTo(7, -4)
    ctx.stroke()
  } else {
    ringAt(ctx, r, st, P)
  }
}

/* ---------------------------------------------------------------- labels ---------------------------------------------------------------- */

export type TextCls = 'lab' | 'sub' | 'sunname' | 'filelab' | 'elab'
export interface TextLine {
  text: string
  cls: TextCls
  x: number
  y: number
  anchor: CanvasTextAlign
}
const STYLE: Record<TextCls, { size: number; weight: number; colour: PaintKey; halo: number }> = {
  lab: { size: 13, weight: 500, colour: 'ink', halo: 5 },
  sub: { size: 11, weight: 400, colour: 'muted', halo: 5 },
  sunname: { size: 15, weight: 700, colour: 'sun-ink', halo: 5 },
  filelab: { size: 11, weight: 500, colour: 'file-ink', halo: 4 },
  elab: { size: 10.5, weight: 500, colour: 'muted', halo: 4 },
}

/** Where a node's words go (J2 labelSvg): under it, or beside it on an orbit's left and right, or above it at the top. */
export function labelLines(n: SNode): TextLine[] {
  const r = n.t === 'sun' ? n.r + 8 : n.t === 'artifact' ? n.r * 0.86 + 4 : (n.r || 8) + 4
  const head = wrap(n.label, n.t === 'sun' ? 34 : 22)
  const lines = [...head, n.sub].filter(Boolean)
  const cls = (i: number): TextCls => (n.t === 'sun' && i < head.length ? 'sunname' : n.t === 'file' ? 'filelab' : i >= head.length ? 'sub' : 'lab')
  const pos = n.t === 'sun' || n.under ? 'bottom' : (n.at ?? 'bottom')
  if (pos === 'left' || pos === 'right') {
    const x = (pos === 'right' ? 1 : -1) * (r + 4)
    const y0 = -(lines.length - 1) * 7 + 4
    return lines.map((text, i) => ({
      text,
      cls: cls(i),
      x,
      y: y0 + i * 14,
      anchor: pos === 'right' ? 'left' : 'right',
    }))
  }
  const up = pos === 'top'
  const y0 = up ? -(r + 6) - (lines.length - 1) * 14 : r + 15
  return lines.map((text, i) => ({
    text,
    cls: cls(i),
    x: 0,
    y: y0 + i * 14,
    anchor: 'center',
  }))
}

export function textFont(cls: TextCls, P: MapPaint, bold = false): string {
  const s = STYLE[cls]
  return `${bold ? 700 : s.weight} ${s.size}px ${P.font}`
}

/** The box the lines take, relative to the node (alphabetic baselines at y). */
export function linesBox(ctx: Ctx, lines: TextLine[], P: MapPaint): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const l of lines) {
    ctx.font = textFont(l.cls, P, true)
    const w = ctx.measureText(l.text).width + STYLE[l.cls].halo * 2
    const a = l.anchor === 'center' ? l.x - w / 2 : l.anchor === 'right' ? l.x - w : l.x
    x0 = Math.min(x0, a - 2)
    x1 = Math.max(x1, a + w + 2)
    y0 = Math.min(y0, l.y - STYLE[l.cls].size - 3)
    y1 = Math.max(y1, l.y + 6)
  }
  return { x0, y0, x1, y1 }
}

/** Paint lines with a halo of the sky's colour (J2 paint-order stroke), so a line under the words never hides them. */
export function paintLines(ctx: Ctx, lines: TextLine[], P: MapPaint, opts: { colour?: PaintKey; bold?: boolean } = {}): void {
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  for (const l of lines) {
    const s = STYLE[l.cls]
    ctx.font = textFont(l.cls, P, opts.bold && l.cls === 'lab')
    ctx.textAlign = l.anchor
    // the halo keeps a line from running through the words; a little see-through, so it never shows as a pale box or outline on the sky
    ctx.strokeStyle = P.c.halo
    ctx.lineWidth = s.halo
    ctx.globalAlpha = 0.75
    ctx.strokeText(l.text, l.x, l.y)
    ctx.globalAlpha = 1
    ctx.fillStyle = P.c[opts.colour && l.cls === 'lab' ? opts.colour : s.colour]
    ctx.fillText(l.text, l.x, l.y)
  }
}

/** The focused team's pill: its name and its workflows, in a rounded box stroked by its status. */
export function pillSize(pill: { label: string; sub: string }): {
  w: number
  h: number
} {
  return {
    w: Math.max(pill.label.length * 7.6, pill.sub.length * 6.2) + 26,
    h: 42,
  }
}
/** The click area of a focused team's pill: the whole pill and a little more, never smaller than the old fixed 140 × 48. */
export function pillHit(pill: { label: string; sub: string }): [number, number] {
  const { w, h } = pillSize(pill)
  return [Math.max(140, w + 8), Math.max(48, h + 6)]
}
export function paintPill(ctx: Ctx, n: SNode, P: MapPaint): void {
  if (!n.pill) return
  const { w, h } = pillSize(n.pill)
  const l = look(n.status, P)
  ctx.beginPath()
  ctx.roundRect(-w / 2, -h / 2, w, h, 12)
  ctx.fillStyle = P.c.node
  ctx.fill()
  ctx.strokeStyle = l.stroke
  ctx.lineWidth = Math.max(2, l.width)
  ctx.setLineDash(l.dash)
  ctx.stroke()
  ctx.setLineDash([])
  paintLines(
    ctx,
    [
      { text: n.pill.label, cls: 'lab', x: 0, y: -3, anchor: 'center' },
      { text: n.pill.sub, cls: 'sub', x: 0, y: 13, anchor: 'center' },
    ],
    P,
  )
}
