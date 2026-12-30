import type { State } from '../../components/ui/Mark'
import { clamp, ease, smooth } from './camera'
import type { Cam } from './camera'
import { within } from './pack'
import type { Placed, Placement } from './pack'
import type { Ink, Shapes } from './shapes'
import { cut, lineOf, setName, wide } from './text'

/** What is drawn at which size. A circle is a dot from afar, a mark a little nearer, and up close it has its name, its state and its files.
 *  Pure: from the circles in their places and a camera to a list of shapes for the canvas and a list of words for the page over it. */

export interface Line {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Lit, or stepped back. */
  on: boolean
  /** The reader has not started: the line is broken. */
  dash: boolean
}
export interface Link {
  from: string
  to: string
  on: boolean
}
/** The files of one circle, laid open. Near: it stands at `spot`, with lines to what is written beside it. Far: links to other circles. */
export interface OpenFiles {
  id: string
  far: boolean
  spot: { x: number; y: number; r: number }
  lines: readonly Line[]
  diamonds: ReadonlyArray<{ x: number; y: number; made: boolean }>
  links: readonly Link[]
  /** Circles inside that are lit while a line of theirs is. */
  glow: ReadonlySet<string>
}

export interface Look {
  W: number
  H: number
  /** The middle of the picture, and the radius of the circle you stand in. */
  cx: number
  cy: number
  fit: number
  /** The names of the links stay left of this: the card begins there. */
  edge: number
  cam: Cam
  focus: Placed
  /** The circle you came from, and how far the way between them is, 0 to 1. */
  from: Placed | null
  turn: number
  hover: Placed | null
  tip: Placed | null
  /** The circle whose diamonds are pointed at. */
  tap: Placed | null
  /** The circle that lies open beside the picture. */
  picked: Placed | null
  /** The work is being planned: a circle is an outline, and nothing has a state yet. */
  plan: boolean
  open: OpenFiles | null
  /** How far the files are laid open, and how far their lines have come, 0 to 1. */
  openT: number
  lineT: number
  /** 0 while the picture moves, 1 when it stands. */
  still: number
}

export interface Named {
  id: string
  tag: string
  name: string
  x: number
  y: number
  o: number
}
/** A name in the middle of a closed circle. */
export interface InName extends Named {
  size: number
  lines: string[]
  tagO: number
  word: string
  wordO: number
  tone: '' | 'ask' | 'bad'
  /** Room for the face of who waits for you, above the name, and the number of that builder. */
  sits: number
  no: number | undefined
}
/** A name on the edge of an open one. */
export interface RimName extends Named {
  done: boolean
  /** It stands under its circle. While it changes sides, a circle has both. */
  low?: boolean
}
export interface FaceAt {
  id: string
  x: number
  y: number
  size: number
  no: number | undefined
  o: number
  wait: boolean
}
export interface SignAt {
  x: number
  y: number
  kind: 'ask' | 'bad'
  o: number
  of: Placed[]
}
export interface FilesAt {
  node: Placed
  x: number
  y: number
  o: number
  /** Half the width of the diamonds, and of the diamonds with their words. */
  half: number
  reach: number
  word: string
  wordO: number
}
export interface Picture {
  /** The circles right inside the one you stand in: what the keys reach. */
  level: Array<{ node: Placed; x: number; y: number; F: number }>
  inside: InName[]
  rims: RimName[]
  faces: FaceAt[]
  signs: SignAt[]
  files: FilesAt[]
  /** The name of the whole, in the open middle of its ring; `alone` when it holds nothing yet. */
  heart: { x: number; y: number; o: number; alone: boolean } | null
  /** The same for the team you stand in, when its name fits between its circles. */
  mid: { of: Placed; x: number; y: number; o: number } | null
  tip: RimName | null
  /** The names at the upper edge fade under the row above them. */
  veil: boolean
}

const LINE: Record<State, Ink> = { done: 'ok', ask: 'warn', bad: 'bad', next: 'idle', stop: 'idle', off: 'idle', wait: 'idle', split: 'fg2', live: 'fg' }
/** More diamonds than this are counted in words. */
const DIAMONDS = 5
const RIM = -0.72

/** Which circles hold one in trouble, however deep: they carry its colour all the way out. One that is in trouble as a whole carries its own. */
export function troubleOf(at: Placement): ReadonlyMap<string, 'ask' | 'bad'> {
  const hot = new Map<string, 'ask' | 'bad'>()
  for (const n of at.byId.values()) {
    const s = n.c.state
    if (s !== 'ask' && s !== 'bad') continue
    for (let p = n.kids.length ? n : n.parent; p; p = p.parent) if (hot.get(p.c.id) !== 'ask') hot.set(p.c.id, s)
  }
  return hot
}
/** The radius that is free around the middle of the whole. */
export const holeOf = (at: Placement): number => Math.min(at.root.r, ...at.root.kids.map((k) => Math.hypot(k.x, k.y) - k.r))

/** A circle right inside the whole that has no number is a team: its name stands on top, or in its middle while you are in it. */
const isTeam = (n: Placed): boolean => n.depth === 1 && n.c.tag === ''
export const begun = (c: Placed['c']): string => {
  const all = (k: Placed['c']): Placed['c'][] => (k.kids.length ? k.kids.flatMap(all) : [k]), leaves = all(c)
  return `${leaves.filter((k) => k.state !== 'next').length} of ${leaves.length} begun`
}
/** Whether the name and the line under it fit between the circles inside `n`, at `k` pixels a unit. */
function fitsMid(n: Placed, k: number): boolean {
  const w = Math.max(wide(n.c.name, 14, 600), wide(begun(n.c), 12, 400)) / 2
  return n.kids.every((c) => Math.hypot(Math.max(0, Math.abs(c.x - n.x) * k - w), Math.max(0, Math.abs(c.y - n.y) * k - 18)) >= c.r * k)
}

/** How far a circle is opened into the ones inside it, at `F` pixels. */
export const openness = (n: Placed, F: number, fit: number): number => (n.kids.length === 0 ? 0 : n.crowded ? smooth(fit * 0.36, fit * 0.52, F) : 1)

export function draw(g: Shapes, at: Placement, hot: ReadonlyMap<string, 'ask' | 'bad'>, v: Look): Picture {
  const { cam, fit, turn } = v
  const out: Picture = { level: [], inside: [], rims: [], faces: [], signs: [], files: [], heart: null, mid: null, tip: null, veil: v.focus.depth > 0 || turn < 1 }
  const sx = (x: number): number => v.cx + (x - cam.x) * cam.k
  const sy = (y: number): number => v.cy + (y - cam.y) * cam.k
  /** Names, tags and marks come softly while the picture moves; once it stands, each is there or it is not, whatever size its circle has. */
  const settled = (o: number): number => o + (Math.round(o) - o) * v.still
  const step = (a: number, b: number, F: number): number => settled(smooth(a, b, F))
  const mix = (f: (n: Placed | null) => number): number => f(v.from) * (1 - turn) + f(v.focus) * turn
  const openNode = v.open && v.openT > 0 ? at.byId.get(v.open.id) : undefined
  const far = v.open?.far === true
  const lit = new Set<string>(openNode && far ? [v.open!.id, ...v.open!.links.filter((l) => l.on).flatMap((l) => [l.from, l.to])] : [])
  const dim = openNode ? 1 - (far ? 0.72 : 0.86) * v.openT : 1
  const said = new Set<string>()
  const labels: Array<RimName & { F: number }> = []
  const pending: Array<{ n: Placed; x: number; y: number; kind: 'ask' | 'bad'; o: number }> = []
  const beside = (n: Placed, f: Placed | null): number => (f && f.depth > 0 && !within(n, f) && !within(f, n) ? 1 : 0)

  const node = (n: Placed, up: number): void => {
    const x = sx(n.X), y = sy(n.Y), F = n.R * cam.k, over = up * n.seen
    if (F < 0.4 || over < 0.01 || x + F < -20 || x - F > v.W + 20 || y + F < -20 || y - F > v.H + 20) return
    const whole = n.depth === 0, o = settled(openness(n, F, fit)), s = n.c.state
    const light = openNode && !(far ? lit.has(n.c.id) : within(n, openNode)) ? dim : 1
    const back = mix((f) => beside(n, f)) * (lit.has(n.c.id) ? 1 - v.openT : 1) // a circle beside the one you stand in steps back, and its words go
    const a = over * light * (1 - 0.62 * back), t = over * light * (1 - back)
    if (whole || o > 0.02) {
      const here = whole ? 0 : mix((f) => (f === n ? 1 : 0))
      const trouble = whole || v.plan || (isTeam(n) && here > 0.5) ? undefined : hot.get(n.c.id)
      const strong = isTeam(n) ? 0 : here
      const tone: Ink = trouble === 'ask' ? 'warn' : trouble === 'bad' ? 'bad' : 'fg'
      if (F > 7) {
        const thin = F < 26, away = 1 - 0.55 * smooth(fit * 1.3, fit * 3, F), waits = whole && v.plan && n.kids.length === 0
        // in a team the edge of the whole would run through what stands beside the picture
        const edge = whole ? mix((f) => (n.kids.some((k) => f && isTeam(k) && within(f, k)) ? 0 : 1)) : 0.4 + 0.6 * o
        g.disc(x, y, F, 'fg', (whole ? 0.014 : thin ? 0.05 : 0.034) * a * (whole ? 1 : o) * (1 - smooth(fit, fit * 2, F)))
        g.ring(x, y, F, tone, 1 + 0.5 * strong, (waits ? 0.4 : whole ? 0.18 : trouble ? 0.75 : (thin ? 0.13 : 0.26) + 0.26 * strong) * a * away * edge, waits ? [2, 7] : undefined)
      }
    }
    if (whole) heart(n, x, y, F, a)
    else if (o < 0.6) closed(n, x, y, F, a * (1 - smooth(0.04, 0.5, o)), t * (1 - smooth(0.02, 0.3, o)))
    // an open circle keeps its name on its edge: the ones right inside the circle you stand in, then every larger one
    if (!whole && o > 0.35 && !far) {
      const mid = isTeam(n) && fitsMid(n, cam.k) ? mix((f) => (f === n ? 1 : 0)) : 0
      if (mid * t > 0.02) out.mid = { of: n, x, y, o: mid * t }
      const need = Math.max(step(54, 58, F), step(30, 34, F) * mix((f) => (f === n.parent ? 1 : 0))) * t * (light < 1 ? 1 - v.openT : 1) * smooth(0.35, 0.65, o) * (1 - mid)
      // at the whole view the lowest ones wear it below, which leaves the middle free
      const low = n.depth === 1 && !isTeam(n) && n.Y > 420 ? 1 - step(fit * 0.52, fit * 0.56, F) : 0
      const high = y - F - 7 * smooth(fit * 0.6, fit * 0.95, F)
      const label = { id: n.c.id, tag: n.c.tag, name: n.c.name, x, done: s === 'done' && !isTeam(n), F }
      if (need * low > 0.02) labels.push({ ...label, y: y + F + 5, o: need * low, low: true })
      if (need * (1 - low) > 0.02 && high > 4 && F < fit * 3.6) labels.push({ ...label, y: high, o: need * (1 - low) })
    }
    if (o > 0.02) for (const k of n.kids) node(k, over * smooth(0.1, 0.6, o))
  }

  // the middle of the ring: what is being made. Before the first workflow the request itself is the circle
  const hole = holeOf(at)
  const heart = (n: Placed, x: number, y: number, F: number, a: number): void => {
    const alone = n.kids.length === 0
    const room = alone ? 1 : n.kids[0]!.crowded ? 0 : step(44, 50, hole * cam.k) * step(150, 180, F)
    const o = a * room * (1 - step(fit * 1.06, fit * 1.34, F))
    if (o > 0.02) out.heart = { x, y, o, alone }
  }

  // a circle that shows nothing of what is inside: a dot, a mark, or its name
  const closed = (n: Placed, x: number, y: number, F: number, a: number, t: number): void => {
    if (a < 0.02) return
    const c = n.c, s = v.plan ? 'next' : c.state, line = LINE[s], mine = openNode === n && !far ? 1 - v.openT : 1
    if (F < 7) {
      if (s === 'ask' || s === 'bad') pending.push({ n, x, y, kind: s, o: a })
      else if (s === 'live') g.disc(x, y, Math.max(1.9, F * 1.05), 'fg', a)
      else g.disc(x, y, Math.max(1.1, F * 0.92), line, (s === 'done' ? 0.85 : s === 'off' ? 0.35 : 0.8) * a)
      return
    }
    g.disc(x, y, F, line === 'idle' ? 'fg' : line, (s === 'live' || s === 'done' ? 0.07 : s === 'off' ? 0.012 : 0.028) * a)
    g.ring(x, y, F, v.plan ? 'fg' : line, 1.2, (v.plan ? 0.4 : s === 'done' ? 0.55 : s === 'live' ? 0.65 : s === 'off' ? 0.4 : 0.85) * a)
    if (c.part && c.part < 1 && F > 12) g.arc(x, y, F, s === 'ask' || s === 'bad' ? line : 'fg', 2.6, a, c.part)
    if (n.kids.length) g.ring(x, y, F - 4, v.plan ? 'fg' : line, 1, 0.4 * a) // it holds others: a second edge
    // the mark: in the middle while the circle is small, on its edge once the name needs the middle. Circles of one size do the same, however deep they lie
    const near = step(27, 32, F)
    const rim = (F + (s === 'live' ? 4 : 0)) * near, mx = x + Math.cos(RIM) * rim, my = y + Math.sin(RIM) * rim
    if (s === 'done') g.mark('done', mx, my, Math.min(9, F * 0.6), a)
    else if ((s === 'stop' || s === 'off') && F > 12) g.mark(s, mx, my, 8, a)
    else if (s === 'ask' || s === 'bad') pending.push({ n, x: mx, y: my, kind: s, o: a })
    else if (s === 'live') {
      const size = F < 13 ? F * 1.8 : clamp(F * 1.85, 24, 28 + 8 * smooth(60, 90, F))
      g.disc(mx, my, size * 0.58, 'bg', a)
      if (F > 13) out.faces.push({ id: c.id, x: mx, y: my, size, no: c.builder, o: a, wait: false })
      else g.mark('face', mx, my, size / 2, a)
    }
    if (c.news) {
      const px = x - Math.cos(RIM) * F, py = y + Math.sin(RIM) * F, r = F < 20 ? 2.5 : 4
      g.disc(px, py, r + 2, 'bg', a)
      g.disc(px, py, r, 'primary', a)
    }
    const free = smooth(0.4, 1, near) // the name comes once the mark has left the middle
    const o = free * t * mine
    if (free * t < 0.02) return
    if (o > 0.5) said.add(c.id)
    const large = 12 + smooth(33, 37, F) + smooth(46, 64, F)
    const team = c.part !== undefined
    const sits = s === 'ask' && !team && F >= 60 ? (F >= 75 ? 36 : 30) : 0
    const { size, lines } = setName(c.name, F, large, sits ? 2 : F < 40 ? 3 : 4)
    const small = F < (team ? 44 : 74) && lines.length > 2 // a long name takes the room of the two small lines
    const roomy = v.plan && lines.length === 1 && F > 38 // nothing else stands in a circle of a plan
    const tagO = c.tag === '' || small ? 0 : roomy ? 1 : step(56, 60, F)
    const wordO = c.word === '' || small ? 0 : roomy ? 1 : team ? step(34, 40, F) : step(48, 56, F)
    if (o > 0.02) {
      // the word stands under the name, where the circle is narrower already
      const low = (lines.length * lineOf(size) + 16) / 2, word = wordO > 0.02 ? cut(c.word, 2 * Math.sqrt(Math.max(1, F * F - low * low)) - 8, 12, 400) : c.word
      const name: InName = { id: c.id, tag: c.tag, name: c.name, x, y, o, size, lines, tagO, word, wordO, tone: s === 'ask' || s === 'bad' ? s : c.open ? 'ask' : '', sits, no: c.builder }
      out.inside.push(name)
    }
    const show = c.files > 0 && !v.plan ? o * step(50, 58, F) : 0
    if (show > 0.02) {
      const k = Math.min(DIAMONDS, c.files), wordF = step(100, 120, F), py = y + F * (sits ? 0.84 : 0.7), w = (wide(c.fileWord, 12, 500) + 9) * wordF
      const half = k * 7.5, left = x - w / 2, hotNow = v.tap === n
      if (wordF > 0.02 || hotNow) pill(left - half - 9, py, half * 2 + 18 + w, hotNow ? 0.14 * show : 0.055 * wordF * show)
      for (let i = 0; i < k; i++) g.diamond(left + (i - (k - 1) / 2) * 15, py, s === 'done' || s === 'off', show)
      out.files.push({ node: n, x, y: py, o: show, half, reach: half + 9 + w / 2, word: c.fileWord, wordO: wordF * show })
    }
  }
  const pill = (x: number, y: number, w: number, o: number): void => g.stroke(x + 14, y, x + w - 14, y, 'fg', 28, o)

  node(at.root, 1)
  if (!v.open) out.level = v.focus.kids.map((n) => ({ node: n, x: sx(n.X), y: sy(n.Y), F: n.R * cam.k }))

  if (openNode && v.open) {
    if (far) bows(g, at, v, out, labels, sx, sy)
    else near(g, v)
    for (const id of v.open.glow) {
      const n = at.byId.get(id)
      if (n) g.ring(sx(n.X), sy(n.Y), n.R * cam.k, 'fg', 2, 0.9 * v.openT)
    }
  }

  // the larger circle keeps its name when two would touch
  const kept: Array<[number, number, number, number]> = []
  for (const m of labels.sort((a, b) => b.F - a.F)) {
    const w = rimWidth(m), b: [number, number, number, number] = [m.x - w / 2 - 6, m.y - 9, m.x + w / 2 + 6, m.y + 9]
    if (kept.some((k) => b[0] < k[2] && b[2] > k[0] && b[1] < k[3] && b[3] > k[1])) continue
    kept.push(b)
    out.rims.push(m)
    if (m.o > 0.5) said.add(m.id)
  }
  out.faces.sort((a, b) => a.y - b.y)
  // marks that lie close together become one with a number
  for (const s of pending.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'ask' ? -1 : 1))) {
    const near = out.signs.find((h) => h.kind === s.kind && Math.hypot(h.x - s.x, h.y - s.y) < 20)
    if (near) near.of.push(s.n)
    else out.signs.push({ x: s.x, y: s.y, kind: s.kind, o: s.o, of: [s.n] })
  }
  if (v.picked && v.picked !== v.hover) g.ring(sx(v.picked.X), sy(v.picked.Y), v.picked.R * cam.k, 'fg', 2.2, 0.85)
  if (v.hover) g.ring(sx(v.hover.X), sy(v.hover.Y), Math.max(5, v.hover.R * cam.k), 'fg', 2, 0.85)
  if (v.tip && !said.has(v.tip.c.id)) {
    const n = v.tip, r = Math.max(9, n.R * cam.k)
    out.tip = { id: n.c.id, tag: n.c.tag, name: n.c.name, x: sx(n.X), y: Math.max(12, sy(n.Y) - r - 13), o: 1, done: false }
  }
  return out
}

/** A name on an edge is never wider than this; the page cuts the rest. */
export const RIM_MOST = 240
export const rimWidth = (m: { tag: string; name: string; done: boolean }): number =>
  Math.min(RIM_MOST, (m.tag ? wide(`${m.tag} `, 13, 400) : 0) + wide(m.name, 13, 600)) + (m.done ? 18 : 0)

/** The lines of the near view. They come from the left: first what went in, then what came out. */
function near(g: Shapes, v: Look): void {
  const { lines, diamonds } = v.open as OpenFiles
  const xs = [...lines.flatMap((l) => [l.x0, l.x1]), ...diamonds.map((d) => d.x)]
  if (xs.length === 0) return
  const from = Math.min(...xs), reach = from + (Math.max(...xs) - from + 6) * ease(v.lineT)
  const STEPS = 28
  for (const l of [...lines].sort((a, b) => Number(a.on) - Number(b.on))) {
    const bend = Math.max(24, (l.x1 - l.x0) * 0.5), ink: Ink = l.on ? 'fg2' : 'line-far', width = l.on ? 1.4 : 1.2
    const curve = (t: number): [number, number] => {
      const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
      return [a * l.x0 + b * (l.x0 + bend) + c * (l.x1 - bend) + d * l.x1, (a + b) * l.y0 + (c + d) * l.y1]
    }
    let [px, py] = curve(0), run = 0
    for (let i = 1; i <= STEPS; i++) {
      const [x, y] = curve(i / STEPS)
      if (x > reach) break
      g.stroke(px, py, x, y, ink, width, v.openT, run, l.dash ? [4, 4] : undefined)
      run += Math.hypot(x - px, y - py)
      px = x
      py = y
    }
    if (l.x1 <= reach) for (const s of [-1, 1]) g.stroke(l.x1 - 5, l.y1 + 4 * s, l.x1, l.y1, ink, l.on ? 1.6 : 1.4, v.openT)
  }
  for (const d of diamonds) if (d.x <= reach) g.diamond(d.x, d.y, d.made, v.openT)
}

/** The same links on the whole picture: a bow from the maker to each reader, and the name of each end where there is room. */
function bows(g: Shapes, at: Placement, v: Look, out: Picture, labels: unknown[], sx: (x: number) => number, sy: (y: number) => number): void {
  labels.length = 0
  const { id, links } = v.open as OpenFiles, o = v.openT, k = v.cam.k
  const named = new Map<string, Placed>()
  const me = at.byId.get(id)
  if (me) named.set(id, me)
  for (const l of [...links].sort((a, b) => Number(a.on) - Number(b.on))) {
    const p = at.byId.get(l.from), q = at.byId.get(l.to)
    if (!p || !q) continue
    const x0 = sx(p.X), y0 = sy(p.Y), x1 = sx(q.X), y1 = sy(q.Y), d = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / d, uy = (y1 - y0) / d
    const bend = Math.min(70, d * 0.22), r0 = Math.max(3, p.R * k) + 2, r1 = Math.max(3, q.R * k) + 4
    const mx = (x0 + x1) / 2 - uy * bend, my = (y0 + y1) / 2 + ux * bend, t0 = Math.atan2(my - y0, mx - x0), t1 = Math.atan2(y1 - my, x1 - mx)
    const ax = x0 + Math.cos(t0) * r0, ay = y0 + Math.sin(t0) * r0, bx = x1 - Math.cos(t1) * r1, by = y1 - Math.sin(t1) * r1
    const ink: Ink = l.on ? 'fg2' : 'line-far'
    let px = ax, py = ay
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t, x = u * u * ax + 2 * u * t * mx + t * t * bx, y = u * u * ay + 2 * u * t * my + t * t * by
      g.stroke(px, py, x, y, ink, 1.4, o)
      px = x
      py = y
    }
    for (const s of [-0.5, 0.5]) g.stroke(bx - Math.cos(t1 + s) * 7, by - Math.sin(t1 + s) * 7, bx, by, ink, 1.4, o)
    if (l.on) {
      named.set(l.from, p)
      named.set(l.to, q)
    }
  }
  const all = [...named.values()]
  for (const n of all) g.ring(sx(n.X), sy(n.Y), Math.max(4, n.R * k) + (n === me ? 3 : 1), 'fg', n === me ? 2.2 : 1.2, (n === me ? 1 : 0.8) * o)
  const kept = all.map((n) => {
    const r = Math.max(4, n.R * k) * 0.8
    return [sx(n.X) - r, sy(n.Y) - r, sx(n.X) + r, sy(n.Y) + r] as const
  })
  // a name that already stands in its circle is not said twice
  for (const n of all) {
    if (out.inside.some((i) => i.id === n.c.id && i.o > 0.5)) continue
    const name = { id: n.c.id, tag: n.c.tag, name: n.c.name, done: false }, w = rimWidth(name) + 14, r = Math.max(4, n.R * k), cx = sx(n.X), cy = sy(n.Y), side = w / 2 + r + 5
    const free = (dx: number, dy: number): readonly [number, number, number, number] | null => {
      const x = clamp(cx + dx, w / 2, Math.max(w / 2, v.edge - w / 2)), y = cy + dy, b = [x - w / 2, y - 10, x + w / 2, y + 10] as const
      return y > 14 && y < v.H - 14 && !kept.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) ? b : null
    }
    const outward = cx < v.cx ? -1 : 1
    const b = free(0, -r - 13) ?? free(0, r + 13) ?? free(outward * side, 0) ?? free(-outward * side, 0)
    if (!b) continue
    kept.push(b)
    out.rims.push({ ...name, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, o })
  }
}

/** The circle under a point, no deeper than one that is drawn at this size. */
export function hit(at: Placement, v: Look, px: number, py: number, least = 2): Placed | null {
  const x = (px - v.cx) / v.cam.k + v.cam.x, y = (py - v.cy) / v.cam.k + v.cam.y
  if (Math.hypot(x - at.root.X, y - at.root.Y) > at.root.R) return null
  let n = at.root
  for (;;) {
    if (openness(n, n.R * v.cam.k, v.fit) < 0.5 && n.depth > 0) return n
    const k = n.kids.find((c) => Math.hypot(x - c.X, y - c.Y) <= c.R && c.R * v.cam.k >= least)
    if (!k) return n
    n = k
  }
}
