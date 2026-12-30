import { RING, ring, rings } from '../nest/pack'

/** Where every note stands in the picture of the links. Pure: the same notes always give the same picture. */
export interface Dot {
  id: string
  name: string
  x: number
  y: number
  /** With how many notes it is linked. */
  links: number
  /** The circle it stands in, -1 for none. */
  round: number
  /** The note that the picture is about. */
  main?: boolean
}
export interface Round {
  id: string
  name: string
  x: number
  y: number
  r: number
  n: number
}
export interface Line {
  a: number
  b: number
  /** It goes from one circle to another. */
  cross: boolean
}
export interface NoteMap {
  /** Half of what has to fit in the view. */
  R: number
  rounds: Round[]
  dots: Dot[]
  lines: Line[]
}
/** The notes of one project, or of one shelf. */
export interface NoteSet {
  id: string
  name: string
  notes: ReadonlyArray<{ path: string; name: string }>
}

const WORLD = 1000
/** More circles than this are all of one size, on rings in rings. */
const SIZED = RING + 4
/** The angle between one note and the next that leaves no gap and no line (the golden one). */
const GOLDEN = 2.39996

/** A circle for each project, larger for more notes, and in it the notes: the most linked one in the middle. */
export function wholeMap(sets: readonly NoteSet[], links: ReadonlyArray<readonly [string, string]>): NoteMap {
  const degree = new Map<string, number>()
  for (const pair of links) for (const p of pair) degree.set(p, (degree.get(p) ?? 0) + 1)
  const sizes = sets.map((s) => 1.1 + Math.sqrt(s.notes.length) / 2.4)
  let at: ReadonlyArray<{ x: number; y: number }> = [], r: number[] = []
  if (sets.length > SIZED) ({ at, r } = rings(sets.length))
  else if (sets.length > 0) {
    const all = ring(sizes, { gap: 0.3, edge: 0.35, free: sets.length > 1 ? 0.16 : 0 })
    at = all.at.map((p) => ({ x: p.x / all.R, y: p.y / all.R }))
    r = sizes.map((s) => s / all.R)
  }
  const rounds = sets.map((s, i): Round => ({ id: s.id, name: s.name, x: at[i]!.x * WORLD, y: at[i]!.y * WORLD, r: r[i]! * WORLD, n: s.notes.length }))
  const dots: Dot[] = [], index = new Map<string, number>()
  sets.forEach((s, round) => {
    const o = rounds[round]!, n = s.notes.length
    const order = [...s.notes].sort((a, b) => (degree.get(b.path) ?? 0) - (degree.get(a.path) ?? 0))
    order.forEach((note, i) => {
      const angle = i * GOLDEN, far = n === 1 ? 0 : o.r * 0.8 * Math.sqrt((i + 0.5) / n)
      index.set(note.path, dots.length)
      dots.push({ id: note.path, name: note.name, x: o.x + Math.cos(angle) * far, y: o.y + Math.sin(angle) * far, links: degree.get(note.path) ?? 0, round })
    })
  })
  // two notes that name each other are one line
  const seen = new Set<number>()
  const lines = links.flatMap(([p, q]): Line[] => {
    const a = index.get(p), b = index.get(q)
    if (a === undefined || b === undefined) return []
    const pair = Math.min(a, b) * dots.length + Math.max(a, b)
    if (seen.has(pair)) return []
    seen.add(pair)
    return [{ a, b, cross: dots[a]!.round !== dots[b]!.round }]
  })
  return { R: WORLD, rounds, dots, lines }
}

/** One note with the notes it is linked with around it, in the pixels of a small picture. */
export function starMap(self: { path: string; name: string }, others: ReadonlyArray<{ path: string; name: string }>, half: number, reach: number): NoteMap {
  const dots: Dot[] = others.map((o, i) => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / others.length
    return { id: o.path, name: o.name, x: Math.cos(a) * reach * 1.25, y: Math.sin(a) * reach, links: 1, round: -1 }
  })
  dots.push({ id: self.path, name: self.name, x: 0, y: 0, links: others.length, round: -1, main: true })
  return { R: half, rounds: [], dots, lines: others.map((_, i) => ({ a: i, b: others.length, cross: false })) }
}
