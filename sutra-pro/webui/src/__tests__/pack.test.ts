import { describe, expect, it } from 'vitest'
import type { NestCircle } from '../three/nest/circle'
import { RING, WORLD, place, ring, rings, ringsFor, within } from '../three/nest/pack'
import type { Placed } from '../three/nest/pack'

const circle = (id: string, kids: NestCircle[] = []): NestCircle => ({ id, name: id, tag: '', state: 'next', word: '', done: 0, total: 1, files: 0, fileWord: '', kids })
const ringOf = (n: number): NestCircle => circle('all', Array.from({ length: n }, (_, i) => circle(`c${i}`)))
const COUNTS = Array.from({ length: 200 }, (_, i) => i + 1)

/** What is wrong with the places of a tree: circles that touch, or stick out of the one they are in. */
function faults(n: Placed): string[] {
  const out: string[] = []
  n.kids.forEach((a, i) => {
    if (!(a.r > 0)) out.push(`${a.c.id} has no size`)
    if (Math.hypot(a.x - n.x, a.y - n.y) + a.r > n.r * 0.9999) out.push(`${a.c.id} sticks out of ${n.c.id}`)
    n.kids.slice(i + 1).forEach((b) => {
      if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 1.0001) out.push(`${a.c.id} and ${b.c.id} touch`)
    })
    out.push(...faults(a))
  })
  return out
}
/** Any tree: a random number of circles in each, some with circles of their own. */
function randomTree(seed: number): NestCircle {
  let a = seed * 2654435761
  const rnd = (n: number): number => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  let no = 0
  const make = (depth: number): NestCircle => circle(`c${no++}`, depth < 4 && (depth === 0 || rnd(3) === 0) ? Array.from({ length: 1 + rnd(rnd(5) === 0 ? 40 : 9) }, () => make(depth + 1)) : [])
  return make(0)
}

describe('where the circles sit', () => {
  it('any number from 1 to 200: none touch, and all lie inside the edge', () => {
    expect(COUNTS.flatMap((n) => faults(place(ringOf(n)).root).map((f) => `${n}: ${f}`))).toEqual([])
  })

  it('circles in circles in circles: none touch, and each lies inside the one that holds it', () => {
    expect(Array.from({ length: 300 }, (_, i) => faults(place(randomTree(i + 1)).root).map((f) => `tree ${i + 1}: ${f}`)).flat()).toEqual([])
  })

  it('the first stands at twelve o’clock, and the next ones go round with the clock', () => {
    for (const n of COUNTS.slice(1)) {
      const [first, second] = place(ringOf(n)).root.kids as [Placed, Placed]
      expect(Math.abs(first.x)).toBeLessThan(1e-6)
      expect(first.y).toBeLessThan(0)
      if (n > 2) expect(second.x).toBeGreaterThan(0)
    }
    const ring = place(ringOf(RING)).root.kids, turn = ring.map((k) => (Math.atan2(k.x, -k.y) + 2 * Math.PI) % (2 * Math.PI))
    expect(turn).toEqual([...turn].sort((a, b) => a - b))
  })

  it('one alone stands in the middle', () => {
    const [only] = place(ringOf(1)).root.kids as [Placed]
    expect([only.x, only.y]).toEqual([0, 0])
    expect(only.r).toBeGreaterThan(WORLD * 0.6)
  })

  it('the same tree always gives the same places', () => {
    const places = (seed: number): number[] => [...place(randomTree(seed)).byId.values()].flatMap((n) => [n.x, n.y, n.r])
    for (const seed of [1, 2, 3, 40]) expect(places(seed)).toEqual(places(seed))
  })

  it('more than eight are all of one size, smaller the more there are, and fill the circle well', () => {
    let before = 1
    for (const n of COUNTS.slice(RING)) {
      const pack = rings(n), r = pack.r[0]!
      expect(new Set(pack.r).size).toBe(1)
      expect(pack.at).toHaveLength(n)
      expect(r).toBeLessThanOrEqual(before)
      expect(n * r * r).toBeGreaterThan(0.45)
      before = r
    }
  })

  it('on a ring that needs no room in the middle, neighbours stand just as far apart as was asked', () => {
    for (const n of [3, 5, 8]) {
      const { at } = ring(Array.from({ length: n }, () => 1), { gap: 0.16, edge: 0.36, free: 0 })
      expect(Math.hypot(at[0]!.x - at[1]!.x, at[0]!.y - at[1]!.y)).toBeCloseTo(2.16, 6)
    }
  })

  it('from nine on they stand on rings in rings', () => {
    expect(place(ringOf(RING + 1)).root.kids.map((k) => k.r / WORLD)).toEqual(rings(RING + 1).r)
  })

  it('a ring has room for what it says: 6 round 1 in a circle three times as large', () => {
    expect(ringsFor(1 / 3)).toEqual([6, 1])
    expect(ringsFor(0.5)).toEqual([2])
  })

  it('up to eight leave the middle of the whole free for its name', () => {
    for (let n = 2; n <= RING; n++) {
      const open = Math.min(...place(ringOf(n)).root.kids.map((k) => Math.hypot(k.x, k.y) - k.r))
      expect(open / WORLD).toBeGreaterThan(0.19)
    }
  })

  it('what holds more is larger, but never leaves the others without room for a name', () => {
    const many = circle('many', Array.from({ length: 6 }, (_, i) => circle(`m${i}`)))
    const kids = place(circle('all', [circle('a'), many, circle('b'), circle('c')])).root.kids
    const [a, m] = kids as [Placed, Placed]
    expect(m.r).toBeGreaterThan(a.r * 1.2)
    expect(m.r).toBeLessThanOrEqual(a.r * 2.0001)
  })

  it('only the ones among more than eight count as crowded', () => {
    expect(place(ringOf(RING)).root.kids.some((k) => k.crowded)).toBe(false)
    expect(place(ringOf(RING + 1)).root.kids.every((k) => k.crowded)).toBe(true)
  })

  it('knows what lies in what', () => {
    const { root, byId } = place(circle('all', [circle('a', [circle('b')]), circle('c')]))
    const n = (id: string): Placed => byId.get(id) as Placed
    expect([within(n('b'), n('a')), within(n('b'), root), within(n('a'), n('a')), within(n('a'), n('b')), within(n('c'), n('a'))]).toEqual([true, true, true, false, false])
  })
})
