import type { NestCircle } from './circle'

/** Where every circle sits. Pure: the same tree always gives the same picture, and a circle keeps its place until something is added.
 *
 *  Up to RING circles stand on one ring, the first at twelve o'clock and the next ones clockwise, each touching the edge from inside. What
 *  holds more is larger. More of them stand on rings in rings, all of one size and as large as they fit. */
export const RING = 8

export interface Point {
  x: number
  y: number
}
/** Circles in a circle of radius 1. */
export interface Pack {
  at: Point[]
  r: number[]
}

const TURN = Math.PI * 2
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)
/** From twelve o'clock, clockwise (y goes down, as on a screen). */
const onRing = (radius: number, angle: number): Point => ({ x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius })

export interface Room {
  /** Between two circles, and between a circle and the edge, in the units of the sizes. */
  gap: number
  edge: number
  /** The part of the radius that stays open in the middle, for the name of the whole. */
  free: number
}

/** One ring of circles of these sizes: the radius around them, and where each one sits, in the units of the sizes. */
export function ring(sizes: readonly number[], { gap, edge, free }: Room): { R: number; at: Point[] } {
  const most = Math.max(...sizes)
  if (sizes.length === 1) return { R: most + edge, at: [{ x: 0, y: 0 }] }
  const next = (i: number): number => sizes[(i + 1) % sizes.length] as number
  // the angle that two neighbours take up on a ring of radius R
  const steps = (R: number): number[] =>
    sizes.map((s, i) => {
      const a = R - s - edge, b = R - next(i) - edge, apart = s + next(i) + gap
      return Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - apart * apart) / (2 * a * b))))
    })
  let lo = most + edge + 1e-6, hi = (sum(sizes) + sizes.length * gap) * 2 + edge + most
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2
    if (sum(steps(mid)) > TURN) lo = mid
    else hi = mid
  }
  const stand = (R: number): Point[] => {
    const step = steps(R), left = (TURN - sum(step)) / sizes.length
    let angle = 0
    return sizes.map((s, i) => {
      const p = onRing(R - s - edge, angle)
      angle += (step[i] as number) + left
      return p
    })
  }
  // two large ones with a small one between them can meet over its head: then the ring grows until they do not
  const apart = (at: readonly Point[]): boolean =>
    at.every((p, i) => at.every((q, j) => j <= i || Math.hypot(p.x - q.x, p.y - q.y) >= (sizes[i] as number) + (sizes[j] as number) + gap * 0.5))
  let R = Math.max(hi, free ? (2 * most + edge) / (1 - free) : 0), at = stand(R)
  while (!apart(at)) at = stand((R *= 1.01))
  return { R, at }
}

/** How many circles of radius r each ring holds, from the edge to the middle, in a circle of radius 1. */
export function ringsFor(r: number): number[] {
  const counts: number[] = []
  for (let radius = 1 - r; radius > -1e-12; radius -= 2 * r) counts.push(radius < r ? 1 : Math.floor(Math.PI / Math.asin(Math.min(1, r / radius)) + 1e-9))
  return counts
}
/** The part of its place that a circle fills when many of one size stand together. */
const FILL = 0.94

/** `n` circles of one size on rings in rings, as large as they fit, in the order of the ring they stand on: the outermost first. */
export function rings(n: number): Pack {
  if (n < 1) return { at: [], r: [] }
  let lo = 1e-4, hi = 1
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2
    if (sum(ringsFor(mid)) >= n) lo = mid
    else hi = mid
  }
  const at: Point[] = []
  ringsFor(lo).forEach((room, i) => {
    const count = Math.min(room, n - at.length), radius = 1 - lo * (2 * i + 1)
    for (let k = 0; k < count; k++) at.push(count === 1 && radius < 2 * lo ? { x: 0, y: 0 } : onRing(radius, (k * TURN) / count))
  })
  return { at, r: at.map(() => lo * FILL) }
}

/* ---------- a whole tree ---------- */

/** A circle in its place. World units: the whole is 1000 in radius, with its middle at 0, 0. X, Y, R and seen are what is shown now; while
 *  the picture grows they are on their way to x, y, r and 1. */
export interface Placed {
  c: NestCircle
  parent: Placed | null
  kids: Placed[]
  /** 0 for the whole. */
  depth: number
  /** It stands among more than RING others, all of one size: there it is drawn shut until you come near. */
  crowded: boolean
  x: number
  y: number
  r: number
  X: number
  Y: number
  R: number
  seen: number
}
export interface Placement {
  root: Placed
  byId: ReadonlyMap<string, Placed>
}
export const WORLD = 1000

/** On the first level a single circle beside ones that hold others is drawn larger, so that its name fits. */
const ALONE = 1.75
/** The room on each level, and how many times the smallest circle of a ring its largest may be. */
const ROOM: ReadonlyArray<Room & { spread: number }> = [
  { gap: 0.3, edge: 0.36, free: 0.2, spread: 2 },
  { gap: 0.16, edge: 0.36, free: 0, spread: 2.6 },
  { gap: 0.16, edge: 0.24, free: 0, spread: 2.6 },
]

/** The circles inside `c` in a circle of radius 1, and the size that `c` asks for beside others (a single one asks for 1). */
function inside(c: NestCircle, depth: number, packs: Map<NestCircle, Pack>): number {
  if (c.kids.length === 0) return 1
  const wants = c.kids.map((k) => inside(k, depth + 1, packs))
  if (c.kids.length > RING) {
    const pack = rings(c.kids.length)
    packs.set(c, pack)
    return 1 / (pack.r[0] as number)
  }
  const mixed = depth === 0 && c.kids.some((k) => k.kids.length > 0)
  // a circle that shows how much of it is built is as large here as in a group, so that its edge can be compared
  const even = c.kids.some((k) => k.part !== undefined)
  const asked = wants.map((w, i) => (mixed && !even && (c.kids[i] as NestCircle).kids.length === 0 ? ALONE : w))
  const room = ROOM[Math.min(depth, ROOM.length - 1)] as (typeof ROOM)[number], least = even ? 0 : Math.max(...asked) / room.spread
  const sizes = asked.map((w) => Math.max(w, least))
  // a team (it has no number) keeps its middle open for its own name, and the whole around teams has room for the names on top of them
  const wide = !even && (depth === 1 ? c.tag === '' : depth === 0 && c.kids.some((k) => k.tag === '' && k.kids.length > 0))
  const { R, at } = ring(sizes, wide ? { ...room, free: 0.24 } : room)
  packs.set(c, { at: at.map((p) => ({ x: p.x / R, y: p.y / R })), r: sizes.map((s) => s / R) })
  return R
}

export function place(tree: NestCircle): Placement {
  const packs = new Map<NestCircle, Pack>(), byId = new Map<string, Placed>()
  inside(tree, 0, packs)
  const set = (c: NestCircle, parent: Placed | null, x: number, y: number, r: number): Placed => {
    const node: Placed = { c, parent, kids: [], depth: parent ? parent.depth + 1 : 0, crowded: (parent?.c.kids.length ?? 0) > RING, x, y, r, X: x, Y: y, R: r, seen: 1 }
    byId.set(c.id, node)
    const pack = packs.get(c)
    if (pack) node.kids = c.kids.map((k, i) => set(k, node, x + (pack.at[i] as Point).x * r, y + (pack.at[i] as Point).y * r, (pack.r[i] as number) * r))
    return node
  }
  return { root: set(tree, null, 0, 0, WORLD), byId }
}

/** Is `n` the circle `top` or somewhere in it? */
export function within(n: Placed, top: Placed): boolean {
  for (let p: Placed | null = n; p; p = p.parent) if (p === top) return true
  return false
}
