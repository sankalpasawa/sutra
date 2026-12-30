import type { ProjectNode } from '../../api/project'

/** Which team waits for which, as boxes in columns: a team stands one column behind the last of the teams it waits for. */
export interface Placed {
  id: string
  x: number
  y: number
}
export interface Flow {
  boxes: Placed[]
  lines: Array<{ from: string; to: string; d: string }>
  width: number
  height: number
  /** How wide each box is. */
  wide: number
}

/** A box is as wide as the longest name asks for, from `w` to `most`. */
export const BOX = { w: 190, most: 290, h: 58 }
const AROUND = 58, LETTER = 7.6
/** The column of the names in the table under it: as wide as the longest name asks for, never more. What is left goes to what the teams read. */
export const nameColumn = (letters: number): string => `minmax(112px, ${Math.min(BOX.most, Math.max(128, Math.round(28 + letters * LETTER)))}px)`
const ROW = 88
/** Between two columns: as much as there is room for, and never so little that a line cannot be followed. */
const GAP = { most: 182, least: 56 }
const PAGE = 936 // no wider, also on a wide screen

export function flowOf(steps: ReadonlyArray<Pick<ProjectNode, 'id' | 'depends_on'>>, letters = 0, room = PAGE): Flow {
  const wide = Math.min(BOX.most, Math.max(BOX.w, Math.round(AROUND + letters * LETTER)))
  const byId = new Map(steps.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  const depthOf = (id: string, seen: readonly string[] = []): number => {
    const had = depth.get(id)
    if (had !== undefined) return had
    const before = (byId.get(id)?.depends_on ?? []).filter((b) => byId.has(b) && !seen.includes(b))
    const at = before.length ? 1 + Math.max(...before.map((b) => depthOf(b, [...seen, id]))) : 0
    depth.set(id, at)
    return at
  }
  const cols: string[][] = []
  for (const n of steps) (cols[depthOf(n.id)] ??= []).push(n.id)
  const tall = Math.max(1, ...cols.map((c) => c.length)), height = (tall - 1) * ROW + BOX.h
  const gap = cols.length > 1 ? Math.max(GAP.least, Math.min(GAP.most, (Math.min(PAGE, room) - cols.length * wide) / (cols.length - 1))) : 0
  const boxes = cols.flatMap((ids, i) => ids.map((id, k): Placed => ({ id, x: i * (wide + gap), y: ((tall - ids.length) * ROW) / 2 + k * ROW })))
  const at = new Map(boxes.map((b) => [b.id, b]))
  const lines = steps.flatMap((n) =>
    (n.depends_on ?? []).flatMap((id) => {
      const a = at.get(id), b = at.get(n.id)
      if (!a || !b) return []
      const x0 = a.x + wide, y0 = a.y + BOX.h / 2, x1 = b.x - 4, y1 = b.y + BOX.h / 2, turn = x1 - gap / 2
      return [{ from: id, to: n.id, d: y0 === y1 ? `M${x0} ${y0}H${x1}` : `M${x0} ${y0}H${turn - gap / 4}C${turn} ${y0} ${turn} ${y1} ${turn + gap / 4} ${y1}H${x1}` }]
    }),
  )
  return { boxes, lines, width: cols.length * wide + (cols.length - 1) * gap, height, wide }
}
