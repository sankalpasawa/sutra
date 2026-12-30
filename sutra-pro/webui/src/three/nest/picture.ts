import type { State } from '../../components/ui/Mark'
import { smooth } from './camera'
import type { Cam } from './camera'
import { within } from './pack'
import type { Placed, Placement } from './pack'
import { bows, near } from './links'
import { boxAt, faceOf, markOn, middleOf, needs, placeRims } from './names'
import type { Box, Disc, Label, Middle } from './names'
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
  /** Under the name of the whole: how much there is. */
  count: string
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
  heart: ({ x: number; y: number; o: number; alone: boolean } & Pick<Middle, 'box' | 'lines'>) | null
  /** The same for the team you stand in, when its name fits between its circles. */
  mid: { of: Placed; x: number; y: number; o: number } | null
  tip: RimName | null
  /** The names at the upper edge fade under the row above them. */
  veil: boolean
}

const LINE: Record<State, Ink> = { done: 'ok', ask: 'warn', bad: 'bad', next: 'idle', stop: 'idle', off: 'idle', wait: 'idle', split: 'fg2', live: 'fg' }
/** More diamonds than this are counted in words. */
const DIAMONDS = 5
/** The name of a team is never wider than this in its middle. */
const HEART = 170
/** Where on the edge the dot of an unread message sits: at the upper left. */
const NEWS = [-Math.cos(0.72), -Math.sin(0.72)] as const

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
  return `${leaves.filter((k) => k.state !== 'next' || k.made).length} of ${leaves.length} begun`
}
/** The circles in `n`, and the marks on their edges, as the camera sees them: what stands in the middle of `n` keeps clear of them. */
function aroundMiddle(n: Placed, v: Look): Disc[] {
  const { cam, cx, cy, fit, plan } = v
  return n.kids.flatMap((c) => {
    const x = cx + (c.X - cam.x) * cam.k, y = cy + (c.Y - cam.y) * cam.k, r = c.R * cam.k, s = plan ? 'next' : c.c.state
    const mark = openness(c, r, fit) < 0.5 && r >= needs(c.c.name, s, c.crowded) ? markOn(s, r) : null
    return [{ x, y, r }, ...(mark ? [{ x: x + mark.x, y: y + mark.y, r: mark.r }] : [])]
  })
}

/** Where words stand already: in the circles, in the middle, and at the upper left the way out (`.nest-trail`). */
function wordsOf({ inside, heart, mid }: Picture, v: Look): Box[] {
  const boxes = inside.filter((n) => n.o > 0.3).map((n) => boxAt(n.x, n.y, Math.max(...n.lines.map((l) => wide(l, n.size))), n.lines.length * lineOf(n.size) + 16 * (n.tagO + n.wordO)))
  if (heart) boxes.push(boxAt(heart.x, heart.y, Math.max(...heart.lines.map((l) => wide(l, 14))), (heart.box ? 47 : 0) + 16 + 20 * heart.lines.length))
  if (mid) boxes.push(boxAt(mid.x, mid.y, wide(mid.of.c.name, 14), 36))
  const way: Placed[] = []
  for (let p = v.focus.parent; p && !v.open; p = p.parent) way.unshift(p)
  way.forEach(({ c }, i) => boxes.push({ x0: 0, y0: 12 + i * 26, x1: 60 + i * 5 + Math.min(180, wide([c.tag, c.name].join(' '), 13, 400)), y1: 38 + i * 26 }))
  return boxes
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
  const labels: Label[] = [], marks: Disc[] = []
  const pending: Array<{ n: Placed; x: number; y: number; kind: 'ask' | 'bad'; o: number }> = []
  /** Where a name on top of a circle stands. */
  const onTop = (y: number, F: number): number => y - F - 7 * smooth(fit * 0.6, fit * 0.95, F)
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
      const amid = isTeam(n) ? mix((f) => (f === n ? 1 : 0)) : 0
      const mid = amid * t > 0.02 && wide(n.c.name, 14) <= HEART && middleOf(n.c.name, begun(n.c), x, y, aroundMiddle(n, v))?.lines.length === 1 ? amid : 0
      if (mid) out.mid = { of: n, x, y, o: mid * t }
      const need = Math.max(step(54, 58, F), step(30, 34, F) * mix((f) => (f === n.parent ? 1 : 0))) * t * (light < 1 ? 1 - v.openT : 1) * smooth(0.35, 0.65, o) * (1 - mid)
      // at the whole view the lowest ones wear it below, which leaves the middle free
      const low = n.depth === 1 && !isTeam(n) && n.Y > 420 ? 1 - step(fit * 0.52, fit * 0.56, F) : 0
      const high = onTop(y, F)
      const label = { id: n.c.id, tag: n.c.tag, name: n.c.name, x, done: s === 'done' && !isTeam(n), F, cx: x, cy: y, kids: n.kids.map((k) => ({ x: sx(k.X), y: sy(k.Y), r: k.R * cam.k })) }
      if (need * low > 0.02) labels.push({ ...label, y: y + F + 5, o: need * low, low: true, away: F + 5, turns: false })
      if (need * (1 - low) > 0.02 && high > 4 && F < fit * 3.6) labels.push({ ...label, y: high, o: need * (1 - low), away: y - high, turns: n.Y >= (n.parent as Placed).Y })
    }
    if (o > 0.02) for (const k of n.kids) node(k, over * smooth(0.1, 0.6, o))
  }

  // the middle of the ring: what is being made. Before the first workflow the request itself is the circle
  const hole = holeOf(at)
  const heart = (n: Placed, x: number, y: number, F: number, a: number): void => {
    const alone = n.kids.length === 0
    const room = alone ? 1 : n.kids[0]!.crowded ? 0 : step(44, 50, hole * cam.k) * step(150, 180, F)
    const o = a * room * (1 - step(fit * 1.06, fit * 1.34, F))
    const mid = o <= 0.02 ? null : alone ? { dy: 0, box: true, lines: [n.c.name] } : middleOf(n.c.name, v.count, x, y, aroundMiddle(n, v))
    if (mid) out.heart = { x, y: y + mid.dy, o, alone, box: mid.box, lines: mid.lines }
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
    // the mark: in the middle while the circle is small, on its edge once the name needs the middle
    const need = needs(c.name, s, n.crowded), near = step(need - 2.5, need + 2.5, F), edge = markOn(s, F)
    if (edge) {
      const mx = x + edge.x * near, my = y + edge.y * near
      if (a > 0.3) marks.push({ x: mx, y: my, r: Math.min(edge.r, F * 0.6) })
      if (s === 'done') g.mark('done', mx, my, Math.min(9, F * 0.6), a)
      else if (s === 'stop' || s === 'off') g.mark(s, mx, my, Math.min(8, F * 0.6), a)
      else if (s === 'ask' || s === 'bad') pending.push({ n, x: mx, y: my, kind: s, o: a })
      else {
        const size = faceOf(F)
        g.disc(mx, my, size * 0.58, 'bg', a)
        if (F > 13) out.faces.push({ id: c.id, x: mx, y: my, size, no: c.builder, o: a, wait: false })
        else g.mark('face', mx, my, size / 2, a)
      }
    }
    // a team with nothing in it yet, too small for its name: it wears the name on its edge, like the teams beside it
    const rim = isTeam(n) && !n.crowded && !far ? (1 - near) * t * step(18, 22, F) : 0
    if (rim > 0.02) labels.push({ id: c.id, tag: '', name: c.name, x, y: onTop(y, F), o: rim, done: false, F, cx: x, cy: y, away: y - onTop(y, F), turns: n.Y >= (n.parent as Placed).Y, kids: [] })
    if (c.news) {
      const [ux, uy] = NEWS, px = x + ux * F, py = y + uy * F, r = F < 20 ? 2.5 : 4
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
    const tagged = c.tag === '' ? 0 : step(56, 60, F), worded = c.word === '' ? 0 : team ? step(34, 40, F) : step(48, 56, F)
    // the small lines around the name move it up or down, and with it the mark that it keeps clear of
    const lift = ((sits ? sits + 6 : 0) + 16 * (tagged - worded)) / 2
    const { size, lines, down } = setName(c.name, F, large, sits ? 2 : F < 40 ? 3 : 4, edge && { ...edge, y: edge.y - lift })
    const small = F < (team ? 44 : 74) && lines.length > 2 // a long name takes the room of the two small lines
    const roomy = v.plan && lines.length === 1 && F > 38 // nothing else stands in a circle of a plan
    const tagO = c.tag === '' || small ? 0 : roomy ? 1 : tagged
    const wordO = c.word === '' || small ? 0 : roomy ? 1 : worded
    if (o > 0.02) {
      // the word stands under the name, where the circle is narrower already
      const low = (lines.length * lineOf(size) + 16) / 2 + down, word = wordO > 0.02 ? cut(c.word, 2 * Math.sqrt(Math.max(1, F * F - low * low)) - 8, 12, 400) : c.word
      const name: InName = { id: c.id, tag: c.tag, name: c.name, x, y: y + down, o, size, lines, tagO, word, wordO, tone: s === 'ask' || s === 'bad' ? s : c.open ? 'ask' : '', sits, no: c.builder }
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
    if (far) bows(g, at, v, out, sx, sy)
    else near(g, v)
    for (const id of v.open.glow) {
      const n = at.byId.get(id)
      if (n) g.ring(sx(n.X), sy(n.Y), n.R * cam.k, 'fg', 2, 0.9 * v.openT)
    }
  }

  const rims = placeRims(labels, { boxes: wordsOf(out, v), discs: marks }, v.still, { x0: 4, y0: 4, x1: v.edge, y1: v.H - 4 })
  for (const m of rims) if (m.o > 0.5) said.add(m.id)
  out.rims.push(...rims)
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
