/** scenePaint — how one box of the Agent Org scenes is painted. A box is a plane in the Three.js scene whose texture is drawn here, on a
 *  2D canvas, from the same look the 2D fallback uses (graphRender): status stroke, fill, dash, ring and badge; the change mark; the
 *  unseen dot. Text is drawn here, not with DOM overlays or a font file, so it needs no network and follows the theme tokens.
 *  Colours arrive as CSS values (`var(--surface)`, `color-mix(...)`); `colourResolver` turns them into what a canvas accepts, reading
 *  the live theme, so a theme switch just repaints with a new resolver. */
import { chipText, fit, LABEL_SIZE, nodeAppearance, SUB_SIZE } from './graphRender'
import type { LaidNode } from './graphLayout'
import type { NodeMark } from '../api/graph'

/** Texture pixels per layout pixel. */
export const SCALE = 2
/** Room around the box for its rings and tags. */
export const PAD = 10

export interface Colours {
  /** A CSS colour (maybe a var() or a color-mix()) as a canvas colour; '' for `none`. */
  of: (css: string) => string
  font: string
  dispose: () => void
}

/** Resolve CSS colours against the document as it is NOW (the theme on <html>). The probe is an invisible element in the page. */
export function colourResolver(): Colours {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0'
  document.body.appendChild(probe)
  const cache = new Map<string, string>()
  const of = (css: string): string => {
    if (css === '' || css === 'none') return ''
    const hit = cache.get(css)
    if (hit !== undefined) return hit
    probe.style.color = ''
    probe.style.color = css
    const out = probe.style.color === '' ? '' : getComputedStyle(probe).color
    cache.set(css, out)
    return out
  }
  const body = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim()
  return { of, font: body !== '' ? body : 'system-ui, sans-serif', dispose: () => probe.remove() }
}

export interface PaintSpec {
  w: number
  h: number
  line1: string
  line2: string
  stroke: string
  strokeWidth: number
  fill: string
  dash: string
  /** The extra ring of a running box (drawn in the stroke colour). */
  ring: boolean
  badge: '' | '!' | '?'
  badgeFill: string
  selected: boolean
  /** The team being viewed (the org chart's accent ring). */
  current: boolean
  /** Added / moved by the selected change: the small tag above the box. */
  tag: '' | 'added' | 'moved'
  division: boolean
  unread: boolean
  /** A box that just appeared. */
  fresh: boolean
}

/** What to paint for one laid-out node: the 2D fallback's text, look and marks, so both renderers say the same thing. */
export function specOf(n: LaidNode, o: { selected: boolean; mark?: NodeMark; current: boolean; unread: boolean; fresh: boolean }): PaintSpec {
  const { look, stroke, strokeWidth, fill, dash } = nodeAppearance(n.status, o.mark)
  const chip = chipText(n)
  return {
    w: n.w,
    h: n.h,
    line1: fit(chip.line1, n.w, LABEL_SIZE),
    line2: fit(chip.line2, n.w, SUB_SIZE),
    stroke,
    strokeWidth,
    fill,
    dash,
    ring: look.ring,
    badge: look.badge,
    badgeFill: look.badgeFill,
    selected: o.selected,
    current: o.current,
    tag: o.mark?.mark === 'add' ? 'added' : o.mark?.mark === 'move' ? 'moved' : '',
    division: n.kind === 'division',
    unread: o.unread,
    fresh: o.fresh,
  }
}

/** The pixel size of the texture for a box. */
export const textureSize = (w: number, h: number): { w: number; h: number } => ({ w: Math.ceil((w + 2 * PAD) * SCALE), h: Math.ceil((h + 2 * PAD) * SCALE) })

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

const dashOf = (s: string): number[] => (s === '' ? [] : s.split(/\s+/).map(Number).filter((n) => Number.isFinite(n)))

/** Draw a box into `canvas` (resized to its texture size). The box is at (PAD, PAD), `w` x `h` layout pixels. */
export function paintNode(canvas: HTMLCanvasElement, s: PaintSpec, c: Colours): void {
  const size = textureSize(s.w, s.h)
  canvas.width = size.w
  canvas.height = size.h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(SCALE, 0, 0, SCALE, PAD * SCALE, PAD * SCALE)
  ctx.clearRect(-PAD, -PAD, s.w + 2 * PAD, s.h + 2 * PAD)

  const stroke = c.of(s.stroke)
  const accent = c.of('var(--accent)')
  if (s.current) {
    box(ctx, -6, -6, s.w + 12, s.h + 12, 14)
    ctx.lineWidth = 2
    ctx.strokeStyle = accent
    ctx.stroke()
  }
  if (s.ring) {
    box(ctx, -4, -4, s.w + 8, s.h + 8, 12)
    ctx.lineWidth = s.strokeWidth
    ctx.strokeStyle = stroke
    ctx.stroke()
  }
  if (s.fresh || s.selected) {
    ctx.shadowColor = accent
    ctx.shadowBlur = s.fresh ? 12 : 8
  }
  box(ctx, 0, 0, s.w, s.h, 8)
  const fill = c.of(s.fill)
  if (fill !== '') {
    ctx.fillStyle = fill
    ctx.fill()
  }
  ctx.shadowBlur = 0
  ctx.setLineDash(dashOf(s.dash))
  ctx.lineWidth = s.selected ? Math.max(s.strokeWidth, 2.4) : s.strokeWidth
  ctx.strokeStyle = s.selected ? accent : stroke
  ctx.stroke()
  ctx.setLineDash([])

  if (s.division) {
    ctx.fillStyle = c.of('var(--muted)')
    for (const dx of [-16, -8, 0, 8, 16]) {
      ctx.beginPath()
      ctx.arc(s.w / 2 + dx, 5, 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const two = s.line2 !== ''
  ctx.font = `600 ${LABEL_SIZE}px ${c.font}`
  ctx.fillStyle = c.of('var(--ink)')
  ctx.fillText(s.line1, s.w / 2, two ? s.h / 2 - 7 : s.h / 2, s.w - 8)
  if (two) {
    ctx.font = `400 ${SUB_SIZE}px ${c.font}`
    ctx.fillStyle = c.of('var(--muted)')
    ctx.fillText(s.line2, s.w / 2, s.h / 2 + 9, s.w - 8)
  }

  if (s.tag !== '') {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = `600 10px ${c.font}`
    ctx.fillStyle = accent
    ctx.fillText(s.tag, 2, -5)
  }
  if (s.badge !== '') {
    ctx.beginPath()
    ctx.arc(s.w - 2, 2, 8, 0, Math.PI * 2)
    ctx.fillStyle = c.of(s.badgeFill)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `700 12px ${c.font}`
    ctx.fillStyle = c.of('var(--accent-fg)')
    ctx.fillText(s.badge, s.w - 2, 2.5)
  }
  if (s.unread) {
    ctx.beginPath()
    ctx.arc(8, 8, 4, 0, Math.PI * 2)
    ctx.fillStyle = accent
    ctx.fill()
  }
}
