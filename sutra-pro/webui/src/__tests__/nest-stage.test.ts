import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flightMs, wayBetween } from '../three/nest/camera'
import type { NestCircle } from '../three/nest/circle'
import { begun, troubleOf } from '../three/nest/picture'
import type { OpenFiles } from '../three/nest/picture'
import { Stage } from '../three/nest/stage'
import type { Host } from '../three/nest/stage'
import { INKS, KIND, SIZE } from '../three/nest/shapes'
import { boxAt, markOn, placeRims } from '../three/nest/names'
import type { Disc } from '../three/nest/names'
import { cut, lineOf, setName, wide } from '../three/nest/text'

const circle = (id: string, kids: NestCircle[] = [], o: Partial<NestCircle> = {}): NestCircle => ({ id, name: `Name ${id}`, tag: id, state: 'next', word: 'not started', done: 0, total: 1, files: 0, fileWord: '', kids, ...o })
const tree = (more: NestCircle[] = []): NestCircle =>
  circle('all', [circle('a', [circle('a1', [], { files: 2, fileWord: '2 files', state: 'done' }), circle('a2'), circle('a3')]), circle('b'), circle('c'), ...more])

/* the frames of the browser, one at a time and by the clock of the test */
let frames: Array<(t: number) => void> = [], clock = 0
const frame = (ms = 16): boolean => {
  const all = frames
  frames = []
  clock += ms
  all.forEach((f) => f(clock))
  return all.length > 0
}
const rest = (): number => {
  const from = clock
  for (let i = 0; i < 2000 && frame(); i++) continue
  return clock - from
}
let host: { [K in keyof Host]: ReturnType<typeof vi.fn> }
let stage: Stage
const make = (t = tree()): Stage => {
  stage = new Stage(t, host as unknown as Host)
  stage.resize(1024, 541, { left: 164, right: 356, top: 19, bottom: 18 })
  stage.settle()
  return stage
}
/** Where a circle stands in the window, and how large. */
const spot = (id: string): { x: number; y: number; F: number } => {
  const n = stage.at.byId.get(id)!, c = stage.camera()
  return { x: 416 + (n.X - c.x) * c.k, y: 271 + (n.Y - c.y) * c.k, F: n.R * c.k }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // nothing to measure letters on
  frames = []
  clock = 0
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => void (frames = []))
  host = { onStep: vi.fn(), onFiles: vi.fn(), onShut: vi.fn(), onThere: vi.fn() }
  make()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the picture of circles in circles', () => {
  it('the circle you stand in fills the room it has', () => {
    expect(spot('all')).toEqual({ x: 416, y: 271, F: 252 })
    stage.setAt('a')
    rest()
    expect(spot('a').F).toBeCloseTo(252, 3)
    expect(spot('a').x).toBeCloseTo(416, 3)
  })

  it('a press goes one step in, however deep it lands; beside the circle it goes one step out', () => {
    const deep = spot('a1')
    stage.press(deep.x, deep.y)
    expect(host.onStep).toHaveBeenLastCalledWith('a', false)
    rest()
    const one = spot('a2')
    stage.press(one.x, one.y)
    expect(host.onStep).toHaveBeenLastCalledWith('a2', false)
    rest()
    const now = spot('a2'), around = spot('a'), d = Math.hypot(now.x - around.x, now.y - around.y), beside = d + now.F * 1.1
    stage.press(around.x + ((now.x - around.x) / d) * beside, around.y + ((now.y - around.y) / d) * beside)
    expect(host.onStep).toHaveBeenLastCalledWith('a', false)
    rest()
    expect(stage.out()).toBe(true)
    expect(host.onStep).toHaveBeenLastCalledWith('all', false)
    rest()
    expect(stage.out()).toBe(false)
  })

  it('a circle in trouble colours every ring around it, and a team that asks for itself has the colour too', () => {
    const inside = tree([circle('d', [circle('d1', [], { state: 'bad' })])])
    expect([...troubleOf(make(inside).at)]).toEqual([['d', 'bad'], ['all', 'bad']])
    const team = tree([circle('d', [circle('d1')], { state: 'ask' })])
    expect([...troubleOf(make(team).at)]).toEqual([['d', 'ask'], ['all', 'ask']])
  })

  it('the diamonds of a circle open its files', () => {
    stage.setAt('a')
    rest()
    const files = stage.picture.files.find((f) => f.node.c.id === 'a1')!
    stage.press(files.x, files.y)
    expect(host.onFiles).toHaveBeenCalledWith('a1')
    expect(host.onStep).not.toHaveBeenCalled()
  })

  it('a flight takes between 420 and 2600 ms, and with motion switched off none at all', () => {
    stage.setAt('b')
    expect(rest()).toBeGreaterThan(400)
    const far = wayBetween({ x: 0, y: 0, k: 1 }, { x: 9000, y: 0, k: 400 }, 541), near = wayBetween({ x: 0, y: 0, k: 1 }, { x: 1, y: 0, k: 1.05 }, 541)
    expect([flightMs(near), flightMs(far)]).toEqual([420, 2600])
    expect(flightMs(wayBetween({ x: 5, y: 5, k: 2 }, { x: 5, y: 5, k: 2 }, 541))).toBe(0)
    stage.setCalm(true)
    stage.setAt('a')
    frame()
    expect(spot('a').F).toBeCloseTo(252, 3)
    expect(frames).toHaveLength(0)
  })

  it('draws only while something moves', () => {
    const seen = vi.fn(), off = stage.subscribe(seen)
    expect(frames).toHaveLength(0)
    stage.setAt('a')
    rest()
    const drawn = seen.mock.calls.length
    expect(drawn).toBeGreaterThan(20)
    for (let i = 0; i < 50; i++) frame()
    expect(seen).toHaveBeenCalledTimes(drawn)
    stage.setAt('b')
    off()
    expect(frames).toHaveLength(0)
  })

  it('a new answer moves nothing that was there, and what is new comes out of the circle it belongs to', () => {
    const before = ['a', 'b', 'c'].map(spot)
    stage.setTree(tree())
    frame()
    expect(['a', 'b', 'c'].map(spot)).toEqual(before)
    stage.setTree(tree([circle('d')]))
    expect(['a', 'b', 'c'].map(spot)).toEqual(before)
    expect(stage.at.byId.get('d')!.seen).toBe(0)
    let far = 0, was = spot('a')
    for (let i = 0; i < 100 && frame(); i++) {
      const now = spot('a')
      far = Math.max(far, Math.hypot(now.x - was.x, now.y - was.y))
      was = now
    }
    expect(far).toBeLessThan(12)
    expect(stage.at.byId.get('d')!.seen).toBe(1)
  })

  it('the circle under a mouse that rests keeps its ring and its name when news comes that moves nothing', () => {
    // among so many it is too small for its own name, so the name comes with the pointer
    const many = (more: NestCircle[] = []): NestCircle => circle('all', [circle('a', Array.from({ length: 60 }, (_, i) => circle(`a${i + 1}`))), circle('b'), ...more])
    make(many())
    const small = spot('a2'), ringed = (): number => (stage.redraw(), frame(), stage.shapes.count)
    const plain = ringed()
    stage.point(small.x, small.y)
    const pointed = ringed()
    expect(pointed).toBeGreaterThan(plain)
    stage.setTree(many())
    expect(ringed()).toBe(pointed)
    expect(stage.picture.tip?.id).toBe('a2')
    stage.setTree(many([circle('d')]))
    ringed()
    expect(stage.picture.tip).toBeNull()
  })

  it('stays in the circle you stand in when new ones come, and goes to the whole when it is gone', () => {
    stage.setAt('a')
    rest()
    stage.setTree(tree([circle('d')]))
    rest()
    expect(stage.focus.c.id).toBe('a')
    expect(spot('a').F).toBeCloseTo(252, 3)
    stage.setTree(circle('all', [circle('b')]))
    expect(stage.focus.c.id).toBe('all')
  })

  it('the wheel goes in where the pointer is, and tells it once the hand rests', () => {
    const { x, y } = spot('a')
    for (let i = 0; i < 12; i++) stage.wheel(1.15, x, y)
    rest()
    expect(stage.focus.c.id).toBe('a')
    expect(host.onStep).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(host.onStep.mock.calls).toEqual([['a', true]])
    for (let i = 0; i < 60; i++) stage.wheel(0.8, x, y)
    rest()
    expect(stage.focus.c.id).toBe('all')
    expect(spot('all').F).toBeGreaterThan(230)
    expect(spot('all').x).toBeCloseTo(416, 0)
  })

  it('a step from outside, or files that open, take the place of what the wheel had still to tell', () => {
    for (const next of [() => stage.setOpen({ id: 'a1', far: false, spot: { x: 495, y: 266, r: 126 }, lines: [], diamonds: [], links: [], glow: new Set() }), () => stage.setAt('b')]) {
      make()
      for (let i = 0; i < 12; i++) stage.wheel(1.2, spot('a').x, spot('a').y)
      expect(stage.focus.c.id).not.toBe('all')
      next()
      vi.advanceTimersByTime(1000)
      expect(host.onStep).not.toHaveBeenCalled()
      stage.setOpen(null)
    }
  })

  it('"+" goes to the nearest circle, never into the empty middle', () => {
    for (let i = 0; i < 6; i++) {
      stage.zoom(1.6)
      rest()
      const seen = stage.focus.kids.length ? stage.focus.kids : [stage.focus]
      expect(seen.some((n) => Math.hypot(spot(n.c.id).x - 416, spot(n.c.id).y - 271) < spot(n.c.id).F + 252), `press ${i + 1}`).toBe(true)
    }
    expect(stage.focus.depth).toBeGreaterThan(0)
  })

  it('dragging moves the picture with the hand', () => {
    const before = spot('b')
    stage.drag(stage.camera(), 40, -25)
    frame()
    expect(spot('b').x - before.x).toBeCloseTo(40, 6)
    expect(spot('b').y - before.y).toBeCloseTo(-25, 6)
    expect(stage.away()).toBe(true)
    stage.whole()
    rest()
    expect(stage.away()).toBe(false)
  })

  it('with the files open: a press beside them closes them, and the page hears when the flight has ended', () => {
    const open: OpenFiles = { id: 'a1', far: false, spot: { x: 495, y: 266, r: 126 }, lines: [], diamonds: [], links: [], glow: new Set() }
    stage.setOpen(open)
    expect(host.onThere.mock.calls).toEqual([[false]])
    rest()
    expect(host.onThere.mock.calls).toEqual([[false], [true]])
    expect(spot('a1').F).toBeCloseTo(126, 3)
    expect(spot('a1').x).toBeCloseTo(495, 3)
    stage.press(495, 266)
    expect(host.onShut).not.toHaveBeenCalled()
    stage.press(20, 20)
    expect(host.onShut).toHaveBeenCalledOnce()
  })

  it('a flight that a new size of the picture cuts short has ended: the camera is where it was going, and the files are there', () => {
    const open: OpenFiles = { id: 'a1', far: false, spot: { x: 495, y: 266, r: 126 }, lines: [], diamonds: [], links: [], glow: new Set() }
    stage.setOpen(open)
    for (let i = 0; i < 6; i++) frame()
    stage.resize(1024, 519, { left: 164, right: 356, top: 19, bottom: 18 })
    expect(host.onThere.mock.calls).toEqual([[false], [true]])
    expect(spot('a1').F).toBeCloseTo(126, 3)
    stage.setOpen(null)
    rest()
    stage.setAt('b')
    for (let i = 0; i < 6; i++) frame()
    stage.resize(1024, 541, { left: 164, right: 356, top: 19, bottom: 18 })
    expect(stage.away()).toBe(false)
    expect(host.onThere).toHaveBeenLastCalledWith(false)
  })

  it.each([
    ['new circles come while the camera is on its way', () => { stage.setAt('a'); for (let i = 0; i < 9; i++) frame() }, () => undefined],
    ['the step is made while they come', () => undefined, () => { for (let i = 0; i < 9; i++) frame(); stage.setAt('a') }],
  ])('%s: it ends in the middle of the circle, where that is now', (_, before, after) => {
    before()
    stage.setTree(tree(['d', 'e', 'f', 'g', 'h', 'i'].map((id) => circle(id))))
    after()
    rest()
    expect(spot('a').x).toBeCloseTo(416, 3)
    expect(spot('a').y).toBeCloseTo(271, 3)
    expect(spot('a').F).toBeCloseTo(252, 3)
  })

  it('names stand in the circles that have room; the others show a mark', () => {
    expect(stage.picture.inside.map((n) => n.id)).toEqual(expect.arrayContaining(['b', 'c']))
    const crowd = circle('all', Array.from({ length: 300 }, (_, i) => circle(`w${i}`, [], i === 7 ? { state: 'ask' } : {})))
    make(crowd)
    expect(stage.picture.inside).toEqual([])
    expect(stage.picture.signs.map((s) => [s.kind, s.of.map((n) => n.c.id)])).toEqual([['ask', ['w7']]])
  })

  it('circles of one size show their names alike, however deep they lie', () => {
    const four = (id: string): NestCircle[] => Array.from({ length: 4 }, (_, i) => circle(`${id}${i}`))
    make(circle('all', [circle('p', four('p')), circle('q', four('q')), circle('r')]))
    const F = spot('p0').F
    expect(F).toBeGreaterThan(32)
    expect(F).toBeLessThan(37)
    expect(stage.picture.inside.map((n) => n.id)).toEqual(expect.arrayContaining(['r', 'p0', 'q3']))
  })

  it('a done circle with something left open has its word in the colour of what waits, and news is a dot on the edge', () => {
    make(circle('all', [circle('a', [], { state: 'done', word: 'left open', open: true }), circle('b', [], { state: 'done' })]))
    expect(Object.fromEntries(stage.picture.inside.map((n) => [n.id, n.tone]))).toEqual({ a: 'ask', b: '' })
    const plain = stage.shapes.count
    make(circle('all', [circle('a', [], { state: 'done', news: true }), circle('b', [], { state: 'done' })]))
    expect(stage.shapes.count).toBe(plain + 2)
  })

  it('a circle that waits for an answer shows its builder over its name; a team that waits has the name alone', () => {
    make(circle('all', [circle('w', [], { state: 'ask' }), circle('t', [], { state: 'ask', part: 0.4 })]))
    expect(Object.fromEntries(stage.picture.inside.map((n) => [n.id, n.sits > 0]))).toEqual({ w: true, t: false })
  })

  it('once the picture stands, a name, a tag and a mark is there or it is not, at every size; on the way they come softly', () => {
    const half = (): number[] => {
      const { inside, files, rims } = stage.picture
      return [...inside.flatMap((n) => [n.o, n.tagO, n.wordO]), ...files.flatMap((f) => [f.o, f.wordO]), ...rims.map((r) => r.o)].filter((o) => o > 0.01 && o < 0.99)
    }
    for (let n = 1; n <= 70; n++) {
      make(circle('all', Array.from({ length: n }, (_, i) => circle(`w${i}`, i % 3 ? [] : [circle(`w${i}.1`), circle(`w${i}.2`)], { files: 3, fileWord: '3 files', state: 'done' }))))
      expect(half(), `${n} circles`).toEqual([])
    }
    stage.setAt('w3')
    let soft = 0
    while (frame()) soft += half().length
    expect(soft).toBeGreaterThan(0)
    expect(half()).toEqual([])
  })

  /** Teams have no number: four of them, each with four workflows. */
  const teams = (): NestCircle => circle('all', ['a', 'b', 'c', 'd'].map((t) => circle(t, Array.from({ length: 4 }, (_, i) => circle(`${t}${i}`, [], { state: t === 'a' ? 'done' : i === 0 ? 'ask' : 'next' })), { tag: '', name: t, state: t === 'a' ? 'done' : 'ask' })))
  /** The colour of each edge that is drawn round a circle, by the names in shapes.ts. */
  const edges = (id: string): string[] => {
    const { data, count } = stage.shapes, at = spot(id)
    return Array.from({ length: count }, (_, i) => data.subarray(i * SIZE, (i + 1) * SIZE)).filter((s) => s[3] === KIND.disc && s[7]! > 0 && Math.abs(s[2]! - at.F) < 0.01 && Math.abs(s[0]! - at.x) < 0.01 && Math.abs(s[1]! - at.y) < 0.01).map((s) => INKS[s[6]!]!)
  }

  it('the name of a team stands on top of its circle, without a mark; a numbered circle low in the picture wears it below', () => {
    make(teams())
    const rims = stage.picture.rims
    expect(rims.map((r) => r.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(rims.filter((r) => r.done || r.low || r.y > spot(r.id).y)).toEqual([])
    const numbered = teams()
    make({ ...numbered, kids: numbered.kids.map((k) => ({ ...k, tag: k.id })) })
    expect(stage.picture.rims.find((r) => r.id === 'c')?.low).toBe(true)
    expect(stage.picture.rims.find((r) => r.id === 'a')?.done).toBe(true)
  })

  it('a team with nothing in it yet keeps its name in every window: in its middle, or on its edge while that is too small', () => {
    const all = teams()
    make({ ...all, kids: [...all.kids.slice(0, 3), circle('d', [], { name: 'Launch', tag: '' })] })
    for (const H of [541, 420, 361, 300]) {
      stage.resize(864, H, { left: 134, right: 356, top: 19, bottom: 18 })
      stage.settle()
      const { inside, rims } = stage.picture
      expect([...inside, ...rims].filter((n) => n.id === 'd').map((n) => n.name), `${H} high`).toEqual(['Launch'])
    }
    expect(stage.picture.rims.some((r) => r.id === 'd')).toBe(true)
  })

  it('in a team its name and how much has begun stand in the middle, its edge is plain, and the edge of the whole is gone', () => {
    make(teams())
    expect([edges('all'), edges('b'), stage.picture.mid]).toEqual([['fg'], ['warn'], null])
    stage.setAt('b')
    stage.settle()
    expect([edges('all'), edges('b')]).toEqual([[], ['fg']])
    expect(stage.picture.mid).toMatchObject({ x: 416, y: 271, o: 1 })
    expect(begun(stage.picture.mid!.of.c)).toBe('1 of 4 begun')
    expect(stage.picture.rims).toEqual([])
  })

  it('a team whose name does not fit between its circles keeps it on the edge', () => {
    const all = teams()
    make({ ...all, kids: all.kids.map((k) => ({ ...k, name: 'Customer onboarding emails' })) })
    stage.setAt('b')
    stage.settle()
    expect(stage.picture.mid).toBeNull()
    expect(stage.picture.rims.map((r) => r.id)).toEqual(['b'])
  })

  it('a thousand circles are worked out in a few milliseconds', () => {
    const kids = (id: string, n: number, of: (i: string) => NestCircle): NestCircle[] => Array.from({ length: n }, (_, i) => of(`${id}.${i}`))
    make(circle('all', kids('w', 8, (a) => circle(a, kids(a, 8, (b) => circle(b, kids(b, 16, (c) => circle(c))))))))
    expect(stage.at.byId.size).toBe(1 + 8 + 64 + 1024)
    const t0 = performance.now()
    for (let i = 0; i < 20; i++) {
      stage.wheel(1.05, 300, 200)
      frame()
    }
    expect((performance.now() - t0) / 20).toBeLessThan(40)
  })
})

describe('nothing lies over a name', () => {
  type Box = { id: string; what: string; x0: number; y0: number; x1: number; y1: number }
  const around = (id: string, what: string, x: number, y: number, w: number, h: number): Box => ({ id, what, x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 })
  /** The letters of every name that is shown, and every mark and face, as the picture has them. A letter is 0.56 of its size wide here (text.ts). */
  const shown = (): { names: Box[]; marks: Box[] } => {
    const { inside, rims, heart, faces, signs } = stage.picture, { data, count } = stage.shapes
    const names = [
      ...inside.flatMap((n) => n.lines.map((l, i) => around(n.id, `${n.id} "${l}"`, n.x, n.y + 8 * ((n.sits ? (n.sits + 6) / 8 : 0) + 2 * (n.tagO - n.wordO)) / 2 + (i + 0.5 - n.lines.length / 2) * lineOf(n.size), wide(l, n.size), n.size * 0.7))),
      ...rims.map((n) => around(n.id, `edge ${n.id}`, n.x, n.y, wide(`${n.tag} ${n.name}`, 13) + (n.done ? 18 : 0), 12)),
      ...(heart ? heart.lines.map((l, i) => around('all', `middle "${l}"`, heart.x, heart.y + (heart.box ? 23.5 : 0) - 8 + (i + 0.5 - heart.lines.length / 2) * 20, wide(l, 14), 11)) : []),
    ]
    const marks = [
      ...faces.map((f) => around(f.id, `face ${f.id}`, f.x, f.y, f.size, f.size * 0.9)),
      ...signs.map((m) => around(m.of[0]!.c.id, 'sign', m.x, m.y, 14, 14)),
      ...Array.from({ length: count }, (_, i) => data.subarray(i * SIZE, (i + 1) * SIZE)).filter((d) => d[3] === KIND.done).map((d) => around('', 'tick', d[0]!, d[1]!, d[2]! * 1.4, d[2]! * 1.4)),
    ]
    return { names, marks }
  }
  const over = (): string[] => {
    const { names, marks } = shown(), meet = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
    const middle = names.filter((n) => n.what.startsWith('middle')), cuts = stage.picture.level.filter((c) => middle.some((m) => Math.hypot(Math.max(m.x0 - c.x, 0, c.x - m.x1), Math.max(m.y0 - c.y, 0, c.y - m.y1)) < c.F))
    // under 46 pixels a name that cannot be read is left out
    const broken = stage.picture.inside.filter((n) => spot(n.id).F < 45.5 && !stage.at.byId.get(n.id)!.c.name.split(' ').includes(n.lines.join(' ').replace('…', '').split(' ').pop()!))
    return [...cuts.map((c) => `the middle on ${c.node.c.id}`), ...broken.map((n) => `${n.id} ends inside a word`)].concat(names.flatMap((n, i) => [...names.slice(i + 1).filter((o) => o.id !== n.id || !o.what.includes('"')), ...marks].filter((o) => meet(n, o)).map((o) => `${o.what} on ${n.what}`)))
  }
  const NAMES = ['Refund rules', 'Discounts', 'Failed payments', 'Studios nearby', 'Research the calendar interface', 'Send money back', 'README', 'Attention header with digest', 'Price']
  const STATES = ['done', 'live', 'next', 'done', 'bad', 'done', 'stop', 'ask'] as const
  const leaf = (id: string, i: number): NestCircle => circle(id, [], { name: NAMES[i % NAMES.length]!, state: STATES[i % STATES.length]! })
  const WINDOWS = [[1024, 541], [864, 361]] as const

  it.each([2, 3, 4, 5, 6, 7, 8, 12, 19, 24, 31, 38, 40])('%i workflows side by side, in a large and in a small window', (n) => {
    for (const [W, H] of WINDOWS) {
      for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) {
        make(circle('all', Array.from({ length: n }, (_, i) => circle(`W${i + 1}`, [], { name: NAMES[i % NAMES.length]!, state: STATES[(i + k) % STATES.length]! })), { name: 'Bookings for the studio' }))
        stage.count = `${n} workflows`
        stage.resize(W, H, { left: 134, right: 356, top: 19, bottom: 18 })
        stage.settle()
        expect(over(), `${W} by ${H}`).toEqual([])
      }
    }
  })

  it('groups beside single ones, seen from outside and from inside', () => {
    const group = (id: string, n: number, k: number): NestCircle => circle(id, Array.from({ length: n }, (_, i) => leaf(`${id}.${i + 1}`, i + k)), { name: NAMES[(k + 3) % NAMES.length]!, state: 'live' })
    make(circle('all', [leaf('W1', 3), group('W2', 4, 0), group('W3', 3, 1), circle('W4', [group('W4.1', 3, 3), group('W4.2', 3, 1), leaf('W4.3', 0), leaf('W4.4', 1), leaf('W4.5', 2)], { name: 'Payments' }), leaf('W5', 4), group('W6', 5, 5), leaf('W7', 7)], { name: 'Price check' }))
    for (const [W, H] of WINDOWS)
      for (const at of ['all', 'W2', 'W4', 'W4.2']) {
        stage.resize(W, H, { left: 134, right: 356, top: 19, bottom: 18 })
        stage.setAt(at)
        stage.settle()
        expect(over(), `in ${at}, ${W} by ${H}`).toEqual([])
        expect(stage.picture.rims.some((r) => r.id === at) || at === 'all', `the name of ${at}`).toBe(true)
        // under a circle in the upper half its name would seem to be the one of the circle below
        expect(stage.picture.rims.filter((r) => r.y > spot(r.id).y && stage.at.byId.get(r.id)!.y < stage.at.byId.get(r.id)!.parent!.y)).toEqual([])
      }
  })
})

it('a name whose place is taken goes along its edge, and is left out where it would lie on the circles inside', () => {
  const taken = { boxes: [boxAt(200, 100, 60, 18)], discs: [] }, room = { x0: 0, y0: 0, x1: 400, y1: 400 }
  const at = (kids: Disc[]): number[] => placeRims([{ id: 'a', tag: 'W3', name: 'Checkout', x: 200, y: 100, o: 1, done: false, F: 100, cx: 200, cy: 200, away: 100, turns: false, kids }], taken, 1, room).map((r) => Math.round(r.x))
  /** A circle under the place where the name may go, whose middle lies this far under it. */
  const under = (x: number, far: number): Disc => ({ x, y: 147 + far, r: 20 })
  expect(at([])).toEqual([278])
  expect(at([under(278, 16)])).toEqual([278]) // its rim only
  expect(at([under(278, 8)])).toEqual([122]) // the other side
  expect(at([under(278, 8), under(122, 8)])).toEqual([])
})

describe('a name in its circle', () => {
  it('stays whole on as few lines as it needs', () => {
    expect(setName('Rates', 60, 13, 4)).toMatchObject({ size: 13, lines: ['Rates'] })
    expect(setName('Work out the pay', 60, 13, 4).lines.join(' ')).toBe('Work out the pay')
  })
  it('the word under a name ends inside the circle', () => {
    const says = 'waits for Customer onboarding emails and Quarterly finance reporting'
    make(circle('all', [circle('a', [], { word: says }), circle('b')]))
    const said = stage.now().inside.find((n) => n.id === 'a')!
    expect(said.word).toMatch(/^waits for.*…$/)
    expect(wide(said.word, 12, 400)).toBeLessThan(2 * spot('a').F)
  })
  it('is set smaller before a word is cut, and breaks after a hyphen', () => {
    const { size, lines } = setName('image-reference-research', 45, 13, 3)
    expect(lines.join('')).toBe('image-reference-research')
    expect(lines.length).toBeGreaterThan(1)
    expect(size).toBeLessThanOrEqual(13)
  })
  it('keeps a number like W-24 on one line', () => {
    for (let F = 30; F <= 70; F += 2) expect(setName('Revise W-24: one import', F, 12, 4).lines.some((l) => l.endsWith('W-')), `at ${F}`).toBe(false)
  })
  it('is never cut inside a word where it can end after one, and needs a larger circle when little of it would be left', () => {
    expect(setName('Research the calendar interface', 34, 12, 3).lines.join(' ')).toMatch(/^Research( \w+)*…$/)
    expect(setName('Failed payments', 27, 12, 3).reads).toBe(false)
    expect(setName('Failed payments', 45, 12, 3)).toMatchObject({ reads: true, lines: ['Failed', 'payments'] })
  })
  it('leaves out the width of the mark, or moves down under it', () => {
    const mark = markOn('done', 34)!, { lines, size, down } = setName('Slack reader and writer', 34, 12, 3, mark)
    const top = (-lines.length / 2) * lineOf(size) + down + 3
    expect(top >= mark.y + mark.r || wide(lines[0]!, size) / 2 <= mark.x - mark.r).toBe(true)
  })
  it('ends with a dot-dot-dot when nothing helps, never under 11 pixels', () => {
    const { size, lines } = setName('Incomprehensibilities of the internationalisation', 33, 12, 3)
    expect(size).toBe(11)
    expect(lines.some((l) => l.endsWith('…'))).toBe(true)
    expect(cut('short', 500, 12)).toBe('short')
  })
})
