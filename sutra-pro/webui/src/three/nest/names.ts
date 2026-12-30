import type { State } from '../../components/ui/Mark'
import { clamp, smooth } from './camera'
import type { RimName } from './picture'
import { inLines, setName, wide } from './text'
import type { MarkAt } from './text'

/** Where the words of the picture stand, so that none lies under a mark, a face or another word. Pure, in pixels of the window. */

export interface Disc {
  x: number
  y: number
  r: number
}
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
export const boxAt = (x: number, y: number, w: number, h: number): Box => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 })
const meet = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
const near = (b: Box, d: Disc, gap: number): boolean => Math.hypot(Math.max(b.x0 - d.x, 0, d.x - b.x1), Math.max(b.y0 - d.y, 0, d.y - b.y1)) < d.r + gap

/* ---------- the name in a circle, and the mark on its edge ---------- */

/** The mark sits at the upper right. */
const RIM = -0.72
/** How large the face of a builder is in, or on, a circle of radius `F`. */
export const faceOf = (F: number): number => (F < 13 ? F * 1.8 : clamp(F * 1.85, 24, 28 + 8 * smooth(60, 90, F)))
const RADIUS: Partial<Record<State, number>> = { done: 9, ask: 11, bad: 11, stop: 8, off: 8 }
/** The mark on the edge of a circle, from its middle; null for a state that has none. */
export function markOn(s: State, F: number): MarkAt | null {
  const r = s === 'live' ? faceOf(F) / 2 : RADIUS[s], rim = F + (s === 'live' ? 4 : 0)
  return r ? { x: Math.cos(RIM) * rim, y: Math.sin(RIM) * rim, r } : null
}

/** From one radius to the other a name comes as soon as it can be read there; at the larger one it stands there cut, however long it is. */
const FIRST = 29.5
const LAST = 46
/** On the edge of a small circle a face lies half over the next one, the more so in a crowd: there it has the middle. */
const FACE = 40
const FACE_IN_CROWD = 54
/** The radius from which a circle carries its name. Under it the mark has the middle for itself. */
export function needs(name: string, s: State, crowded: boolean): number {
  if (s === 'live' && crowded) return FACE_IN_CROWD
  let F = s === 'live' ? FACE : FIRST
  while (F < LAST && !setName(name, F, 12, F < 40 ? 3 : 4, markOn(s, F)).reads) F++
  return Math.min(F, LAST)
}

/* ---------- the name of the whole, in the middle of its ring ---------- */

export interface Middle {
  /** Its middle, from the middle of the ring. */
  dy: number
  /** With the little box above the name. */
  box: boolean
  lines: string[]
}
/** The name on one line or on two, with its box or without, and cut only when nothing else fits; null when it has no room between the circles. */
export function middleOf(name: string, count: string, x: number, y: number, discs: readonly Disc[]): Middle | null {
  const one = inLines(name, 170, 14, 1), two = inLines(name, 170, 14, 2)
  const whole = one[0]!.endsWith('…') ? [two] : [one, inLines(name, (wide(name, 14) + 40) / 2, 14, 2)]
  const tries: Array<[boolean, string[]]> = [...[true, false].flatMap((box) => whole.map((l): [boolean, string[]] => [box, l])), ...[130, 100, 76].map((w): [boolean, string[]] => [false, inLines(name, w, 14, 2)])]
  for (const [box, lines] of tries) {
    const above = box ? 47 : 0, H = above + lines.length * 20 + 16
    for (const dy of [-8, 0, 8]) {
      const top = y + dy - H / 2
      const parts = [...(box ? [boxAt(x, top + 20, 40, 40)] : []), ...lines.map((l, i) => boxAt(x, top + above + 10 + i * 20, wide(l, 14), 16)), boxAt(x, top + H - 8, wide(count, 12, 400), 12)]
      if (parts.every((p) => discs.every((d) => !near(p, d, 4)))) return { dy, box, lines }
    }
  }
  return null
}

/* ---------- the names on the edges ---------- */

/** A name on an edge is never wider than this; the page cuts the rest. */
export const RIM_MOST = 240
export const rimWidth = (m: { tag: string; name: string; done: boolean }): number =>
  Math.min(RIM_MOST, (m.tag ? wide(`${m.tag} `, 13, 400) : 0) + wide(m.name, 13, 600)) + (m.done ? 18 : 0)

/** A name that wants to stand on the edge of a circle: above it, or under it when it is `low`. */
export interface Label extends RimName {
  F: number
  /** The middle of its circle, and how far from there the name stands. */
  cx: number
  cy: number
  away: number
  /** The other side of the circle is free for it: nothing stands there that would seem to have this name. */
  turns: boolean
  /** The circles right inside it. */
  kids: readonly Disc[]
}
/** Where on the edge a name may go when its place is taken, in radians from there. */
const ROUND = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]
/** The larger circle keeps its place when two names would meet. A name whose place is taken goes along the edge to one that is free, where it covers
 *  at most the rim of a circle inside its own, and is left out when there is none. While the picture moves the names stay where they are: they fade,
 *  and come back at their new place. */
export function placeRims(labels: readonly Label[], taken: { boxes: readonly Box[]; discs: readonly Disc[] }, still: number, room: Box): RimName[] {
  const out: RimName[] = [], names: Box[] = []
  for (const { F: _, cx, cy, away, turns, kids, ...m } of [...labels].sort((a, b) => b.F - a.F)) {
    const w = rimWidth(m), up = m.low ? 1 : -1
    const box = (x: number, y: number): Box => boxAt(x, y, w + 12, 18)
    const alone = (b: Box): boolean => !names.some((n) => meet(b, n))
    const free = (b: Box): boolean => alone(b) && !taken.boxes.some((t) => meet(b, t)) && !taken.discs.some((d) => near(b, d, 1))
    const spots = (turns ? [up, -up] : [up]).flatMap((side) => ROUND.map((a): [number, number] => [cx + Math.sin(a) * away, cy + side * Math.cos(a) * away]))
    const inside = (b: Box): boolean => b.x0 > room.x0 && b.x1 < room.x1 && b.y0 > room.y0 && b.y1 < room.y1
    const covers = (b: Box): boolean => kids.some((d) => near(b, d, -d.r / 3))
    const to = spots.find(([x, y], i) => free(box(x, y)) && (i === 0 || (inside(box(x, y)) && !covers(box(x, y)))))
    const stays = to === spots[0], [x, y] = still < 0.5 || !to ? spots[0]! : to
    const o = stays ? m.o : m.o * (to ? Math.abs(2 * still - 1) : Math.max(0, 1 - 2 * still))
    if (o <= 0.02 || !alone(box(x, y))) continue
    names.push(box(x, y))
    out.push({ ...m, x, y, o })
  }
  return out
}
