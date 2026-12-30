import { clamp } from '../nest/camera'
import { cut, wide } from '../nest/text'
import type { NoteMap } from './noteMap'

/** Where the name of a project stands at its circle, and on how many lines: so that no note that could be pressed lies under it. */

/** The size of the letters, the height of a line of them, and what the plate has around them, in pixels. */
const LETTERS = 13, LINE = 18, PAD = 16
/** A smaller circle has no name. */
export const NAMED = 26
/** How a name may be set, the best first: on so many lines, and on how much room at the smallest circle. A large circle gives it as much as it is wide. */
const FORMS = [[2, 128], [2, 96], [2, 74], [1, 96], [1, 58]] as const
const MOST = 300
/** A note is drawn up to this far around its point. */
const DOT = 3

export interface Plate {
  /** The middle of the plate, from the middle of the circle: as parts of the radius, and in heights of the plate. */
  at: readonly [across: number, down: number, own: number]
  form: number
  /** Nowhere is free: it lies over a note, which then shows through and can be pressed. */
  over: boolean
}
export interface SetPlate {
  lines: string[]
  w: number
  h: number
  whole: boolean
}

/** A name on one line, or on two before anything of it is cut. */
export function setPlate(name: string, F: number, form = 0): SetPlate {
  const [most, least] = FORMS[form]!, room = clamp(form ? 1.7 * F - PAD : 2 * F, least, MOST), w = (s: string): number => wide(s, LETTERS)
  let lines = [name]
  if (w(name) > room) {
    const words = most === 1 ? [] : name.split(/(?<=[\s\-_/])/)
    const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join('').trim(), words.slice(i + 1).join('').trim()] as const)
    // two even lines; when they do not fit, as much as goes on the first, and the second is cut
    const even = cuts.filter(([a, b]) => Math.max(w(a), w(b)) <= room).sort(([a, b], [c, d]) => Math.max(w(a), w(b)) - Math.max(w(c), w(d)))[0]
    const two = even ?? cuts.filter(([a]) => w(a) <= room).at(-1)
    lines = two ? [two[0], cut(two[1], room, LETTERS)] : [cut(name, room, LETTERS)]
  }
  return { lines, w: Math.ceil(Math.max(...lines.map(w))) + PAD, h: lines.length * LINE + 2, whole: lines.join(' ').length >= name.length && !lines.some((l) => l.endsWith('…')) }
}

/** The places at a circle, the best first: on its upper edge, on its lower one, over it, under it; then the same to one side. */
const PLACES: ReadonlyArray<Plate['at']> = [0, -0.45, 0.45].flatMap((x) => ([[x, -1, 0], [x, 1, 0], [x, -1, -0.5], [x, 1, 0.5]] as const))
const WAYS = FORMS.flatMap((_, form) => PLACES.map((at) => ({ at, form })))

/** A place for every name, found once for the view of the whole (`k` pixels to a unit, `half` of the view): nearer, the notes only move apart. */
export function platesOf(map: NoteMap, k: number, half: { w: number; h: number }): Plate[] {
  type Box = readonly [number, number, number, number]
  const kept: Box[] = []
  return map.rounds.map((o) => {
    const near = Math.max(k, (NAMED + 1) / o.r), F = o.r * near, x = o.x * near, y = o.y * near, set = FORMS.map((_, form) => setPlate(o.name, F, form))
    let best = WAYS[0]!, least = Infinity, over = false, box: Box = [0, 0, 0, 0]
    // only the notes nearby can lie under it
    const dots = map.dots.map((d) => [d.x * near - x, d.y * near - y] as const).filter(([dx, dy]) => Math.abs(dx) < F + MOST && Math.abs(dy) < F + 60)
    WAYS.forEach((way, i) => {
      if (least < 1) return
      const { w, h } = set[way.form]!, cx = way.at[0] * F, cy = way.at[1] * F + way.at[2] * h
      const b: Box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
      const under = dots.filter(([dx, dy]) => dx > b[0] - DOT && dx < b[2] + DOT && dy > b[1] - DOT && dy < b[3] + DOT).length
      let cost = i / 100 + under
      if (near === k) {
        if (x + b[0] < -half.w || x + b[2] > half.w || y + b[1] < -half.h || y + b[3] > half.h) cost += 20
        cost += 20 * kept.filter((q) => x + b[0] < q[2] && x + b[2] > q[0] && y + b[1] < q[3] && y + b[3] > q[1]).length
      }
      if (cost < least) [best, least, over, box] = [way, cost, under > 0, [x + b[0], y + b[1], x + b[2], y + b[3]]]
    })
    if (near === k) kept.push(box)
    return { ...best, over }
  })
}
