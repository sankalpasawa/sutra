import { describe, expect, it, vi } from 'vitest'
import { SIZE } from '../three/nest/shapes'
import { starMap, wholeMap } from '../three/notes/noteMap'
import type { NoteSet } from '../three/notes/noteMap'
import { NoteStage } from '../three/notes/noteStage'

const set = (id: string, n: number): NoteSet => ({ id, name: id, notes: Array.from({ length: n }, (_, i) => ({ path: `${id}${i}`, name: `${id} ${i}` })) })
const inset = { left: 0, right: 0, top: 0, bottom: 0 }
const staged = (sets: NoteSet[], links: Array<[string, string]> = []): NoteStage => {
  const s = new NoteStage(wholeMap(sets, links))
  s.calm = true
  s.resize(800, 600, inset)
  return s
}

describe('where the notes stand', () => {
  it.each([[[17, 6, 11, 7, 8, 5, 9]], [[1]], [[2, 1]], [Array.from({ length: 34 }, (_, i) => 1 + (i % 5))]])('every circle is in the whole and apart from the others, every note in its circle: %j', (sizes) => {
    const m = wholeMap(sizes.map((n, i) => set(`p${i}-`, n)), [])
    m.rounds.forEach((a, i) => {
      expect(Math.hypot(a.x, a.y) + a.r).toBeLessThanOrEqual(m.R + 1e-6)
      m.rounds.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r))
    })
    expect(m.dots).toHaveLength(sizes.reduce((a, b) => a + b, 0))
    for (const d of m.dots) expect(Math.hypot(d.x - m.rounds[d.round]!.x, d.y - m.rounds[d.round]!.y)).toBeLessThan(m.rounds[d.round]!.r)
  })
  it('more notes make a larger circle, and the most linked note is the one in the middle', () => {
    const m = wholeMap([set('a', 20), set('b', 2)], [['a7', 'a1'], ['a1', 'a7'], ['a7', 'a2'], ['a7', 'b0'], ['a1', 'nowhere']])
    expect(m.rounds[0]!.r).toBeGreaterThan(m.rounds[1]!.r)
    expect(m.dots[0]!.id).toBe('a7')
    expect(m.lines.map((l) => l.cross)).toEqual([false, false, true])
  })
  it('nothing written is nothing drawn', () => expect(wholeMap([], [])).toEqual({ R: 1000, rounds: [], dots: [], lines: [] }))
  it('the small picture: the note in the middle, the others around it, a line to each', () => {
    const m = starMap({ path: 'x', name: 'X' }, set('n', 4).notes, 104, 74)
    expect(m.dots.at(-1)).toMatchObject({ id: 'x', x: 0, y: 0, main: true })
    expect(m.lines).toHaveLength(4)
    expect(m.dots[0]!.y).toBeCloseTo(-74)
  })
})

describe('the picture', () => {
  it('names the circles; a note is named when it is pointed at, and found by the place of its point', () => {
    const s = staged([set('a', 9), set('b', 4)])
    expect(s.now().filter((n) => n.kind === 'round').map((n) => n.name)).toEqual(['a', 'b'])
    const map = wholeMap([set('a', 9), set('b', 4)], []), d = map.dots[3]!, k = 300 / 1000
    expect(s.noteAt(400 + d.x * k, 300 + d.y * k)).toBe(d.id)
    expect(s.noteAt(2, 2)).toBe('')
  })
  it.each([600, 460])('a name takes two lines before it is cut, and no plate hides a note, in a picture of %d pixels', (size) => {
    const names = ['Pulse one flow for the studio', 'Pulse one flow for the shop', 'Customer onboarding emails', 'Teacher pay', 'Old booking data']
    const sets = Array.from({ length: 33 }, (_, i) => ({ ...set(`p${i}-`, 1 + ((i * 7) % 12)), name: names[i % 5]! })), map = wholeMap(sets, [])
    const s = new NoteStage(map), k = size / 2000
    s.calm = true
    s.resize(900, size + 60, { left: 0, right: 0, top: 30, bottom: 30 })
    const said = s.now().filter((n) => n.kind === 'round')
    expect(said).toHaveLength(33)
    if (size === 600) expect(said.map((n) => n.lines!.join(' / '))).toContain('Customer / onboarding emails')
    for (const n of said.filter((x) => !x.over)) {
      const h = n.lines!.length * 18 + 2
      const under = map.dots.filter((d) => Math.abs(450 + d.x * k - n.x) < n.w / 2 && Math.abs(size / 2 + 30 + d.y * k - n.y) < h / 2)
      expect(under.map((d) => d.id), n.lines!.join(' / ')).toEqual([])
    }
    // the pointer over a circle tells its whole name
    const o = map.rounds[2]!
    if (size === 600) expect(said.filter((n) => n.over)).toEqual([])
    expect(s.roundAt(450 + o.x * k, size / 2 + 30 + o.y * k)).toBe('Customer onboarding emails')
    expect(s.roundAt(2, 2)).toBe('')
  })
  it('stands still when nothing moves: a change asks for one frame, and that frame for no other', () => {
    const frames: FrameRequestCallback[] = [], ask = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => frames.push(f))
    const s = staged([set('a', 9)])
    expect(frames).toHaveLength(0)
    s.setPicked('a3')
    s.setLit(new Set(['a3']))
    expect(frames).toHaveLength(1)
    frames[0]!(16)
    expect(frames).toHaveLength(1)
    ask.mockRestore()
  })
  it('goes nearer and back to the whole, and never out of reach', () => {
    const frames: FrameRequestCallback[] = [], ask = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => frames.push(f))
    const run = (): void => { while (frames.length) frames.shift()!(1000) }
    const s = staged([set('a', 9), set('b', 4)])
    s.goRound('b')
    run()
    expect(s.camera().k).toBeGreaterThan(0.3)
    s.whole()
    run()
    expect(s.camera()).toEqual({ x: 0, y: 0, k: 0.3 })
    for (let i = 0; i < 40; i++) s.wheel(0.5, 400, 300)
    expect(s.camera().k).toBeCloseTo(0.27)
    ask.mockRestore()
  })
  it('2,000 notes with 3,000 links are worked out in well under a frame each time', () => {
    const sets = Array.from({ length: 20 }, (_, i) => set(`p${i}-`, 100)), id = (i: number): string => `p${i % 20}-${Math.floor(i / 20) % 100}`
    const links = Array.from({ length: 3000 }, (_, i): [string, string] => [id(i), id(i * 7 + 13)])
    const s = staged(sets, links), from = performance.now()
    for (let i = 0; i < 20; i++) s.resize(800 + i, 600, inset)
    expect((performance.now() - from) / 20).toBeLessThan(40)
    expect(s.shapes.count).toBeGreaterThan(4000)
    expect(s.shapes.data.length).toBeGreaterThanOrEqual(s.shapes.count * SIZE)
  })
})
