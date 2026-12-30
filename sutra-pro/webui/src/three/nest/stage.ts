import { clamp, ease, flightMs, smooth, wayBetween } from './camera'
import type { Cam, Way } from './camera'
import type { NestCircle } from './circle'
import { WORLD, place, within } from './pack'
import type { Placed, Placement } from './pack'
import { draw, hit, openness, troubleOf } from './picture'
import type { Look, OpenFiles, Picture } from './picture'
import { Shapes } from './shapes'

/** What stands around the picture: the circle you are in is as large as fits between these, in pixels from the four sides. */
export interface Inset {
  left: number
  right: number
  top: number
  bottom: number
}
/** What the picture tells the page. */
export interface Host {
  /** You stand in this circle now. `free`: you came there with the wheel or by dragging, not in one step. */
  onStep: (id: string, free: boolean) => void
  /** The diamonds of a circle were pressed. */
  onFiles: (id: string) => void
  /** A press beside the files that lie open. */
  onShut: () => void
  /** The flight to the files that lie open has ended (true), or a new one began. */
  onThere: (there: boolean) => void
  /** A single circle was pressed: with this it opens beside the picture, and the camera stays where it is. */
  onOpen?: (id: string) => void
}
interface Flight {
  way: Way
  ms: number
  at: number
  /** The circle you stand in is looked up again at the end. */
  free: boolean
}

/** How long new circles take to their places. */
const GROW = 700
/** How long the words take to be there or not, once the picture stands. */
const SETTLE = 140
/** A single circle does not fill the picture. */
const ALONE = 0.55

/** The moving part of the picture: where the camera is, which circle you stand in, what is on its way. It draws only while something
 *  changes, and knows neither React nor Three.js: both listen to it, so the circles and their names always show the same moment. */
export class Stage {
  readonly shapes = new Shapes()
  picture: Picture
  at: Placement
  focus: Placed
  calm = false
  plan = false
  count = ''
  private hot: ReadonlyMap<string, 'ask' | 'bad'>
  private from: Placed | null = null
  private turn = 1
  private cam: Cam
  private flight: Flight | null = null
  private grow: { at: number; from: Map<string, [number, number, number, number]> } | null = null
  private open: OpenFiles | null = null
  private openT = 0
  private lineT = 0
  private still = 1
  private there = false
  private hover: Placed | null = null
  private tip: Placed | null = null
  private tap: Placed | null = null
  private picked = ''
  private box = { W: 1024, H: 541, cx: 416, cy: 271, fit: 252, edge: 692 }
  private raf = 0
  private last = 0
  private told = 0
  private listeners = new Set<() => void>()

  constructor(
    tree: NestCircle,
    private host: Host,
  ) {
    this.at = place(tree)
    this.hot = troubleOf(this.at)
    this.focus = this.at.root
    this.cam = this.home(this.focus)
    this.picture = this.paint()
  }

  /* ---------- who listens ---------- */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
      if (this.listeners.size === 0) this.rest()
    }
  }
  now = (): Picture => this.picture
  private rest(): void {
    cancelAnimationFrame(this.raf)
    window.clearTimeout(this.told)
    this.raf = 0
    this.last = 0
  }
  private paint(): Picture {
    this.shapes.clear()
    this.picture = draw(this.shapes, this.at, this.hot, this.look())
    for (const fn of [...this.listeners]) fn()
    return this.picture
  }
  /** Draws the next frame, and goes on as long as something moves. */
  redraw = (): void => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
  }
  private frame = (now: number): void => {
    const dt = this.last ? Math.min(60, now - this.last) : 16
    this.raf = 0
    const goesOn = this.advance(this.calm ? 1e6 : dt)
    this.last = goesOn ? now : 0
    this.paint()
    if (goesOn && !this.raf) this.raf = requestAnimationFrame(this.frame)
  }
  /** Everything arrives at once: the first view of a page is a picture, not a flight. */
  settle(): void {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    while (this.advance(1e6)) continue
    this.paint()
  }
  private advance(dt: number): boolean {
    const g = this.grow
    if (g) {
      // the circle you stand in keeps its place on the screen while the others make room
      const f = this.focus, x = (this.cam.x - f.X) / f.R, y = (this.cam.y - f.Y) / f.R, F = this.cam.k * f.R
      g.at += dt
      const t = ease(g.at / GROW)
      for (const [id, [X, Y, R, seen]] of g.from) {
        const n = this.at.byId.get(id) as Placed
        n.X = X + (n.x - X) * t
        n.Y = Y + (n.y - Y) * t
        n.R = R + (n.r - R) * t
        n.seen = seen + (1 - seen) * smooth(0.1, 0.8, t)
      }
      if (!this.flight) this.cam = { x: f.X + x * f.R, y: f.Y + y * f.R, k: F / f.R }
      if (g.at >= GROW) this.grow = null
    }
    const f = this.flight
    if (f) {
      f.at += dt
      const t = f.ms ? Math.min(1, f.at / f.ms) : 1
      this.cam = f.way.at(ease(t))
      if (!f.free) this.turn = Math.max(this.turn, t)
      if (t >= 1) this.land(f)
    } else if (this.turn < 1) this.turn = Math.min(1, this.turn + dt / 240)
    const want = this.open ? 1 : 0
    if (this.openT !== want) this.openT = clamp(this.openT + (want ? dt : -dt) / 300, 0, 1)
    if (this.there && this.lineT < 1) this.lineT = Math.min(1, this.lineT + dt / 640)
    const moves = Boolean(this.grow || this.flight)
    this.still = clamp(this.still + (moves ? -dt : dt) / SETTLE, 0, 1)
    return moves || this.still < 1 || this.turn < 1 || this.openT !== want || (this.there && this.lineT < 1)
  }

  private land(f: Flight): void {
    this.flight = null
    if (f.free) this.refocus(this.box.cx, this.box.cy)
    if (this.open && !this.there) {
      this.there = true
      this.host.onThere(true)
      this.redraw()
    }
  }

  /* ---------- what is given from outside ---------- */
  resize(W: number, H: number, inset: Inset): void {
    const fit = Math.max(40, Math.min(W - inset.left - inset.right, H - inset.top - inset.bottom) / 2)
    const edge = W - Math.max(0, inset.right - 24)
    const cx = inset.left + (W - inset.left - inset.right) / 2, cy = inset.top + (H - inset.top - inset.bottom) / 2
    const b = this.box
    if (b.W === W && b.H === H && b.cx === cx && b.cy === cy && b.fit === fit && b.edge === edge) return
    const f = this.flight, cam = f?.free ? f.way.at(1) : this.cam
    this.cam = { ...cam, k: (cam.k * fit) / b.fit }
    this.box = { W, H, cx, cy, fit, edge }
    // a flight has ended where it was going
    if (this.open || (f && !f.free)) this.cam = this.goal()
    this.turn = 1
    if (f) this.land(f)
    this.paint()
  }
  /** New circles, or the same ones in a new state. What was there goes to its new place; what is new comes out of the circle it is part of. */
  setTree(tree: NestCircle): void {
    const old = this.at, next = place(tree)
    const from = new Map<string, [number, number, number, number]>()
    const was = (n: Placed | undefined): Placed | undefined => n && old.byId.get(n.c.id)
    for (const n of next.byId.values()) {
      const had = was(n) ?? n.kids.map(was).find(Boolean)
      if (had) {
        if (had.X !== n.x || had.Y !== n.y || had.R !== n.r || had.seen !== 1) from.set(n.c.id, [had.X, had.Y, had.R, had.seen])
        continue
      }
      let p = n.parent
      while (p && !was(p)) p = p.parent
      const out = was(p ?? next.root) ?? old.root
      from.set(n.c.id, [out.X, out.Y, n.r * 0.3, 0])
    }
    this.at = next
    this.hot = troubleOf(next)
    const same = (n: Placed | null): Placed | null => (n ? (next.byId.get(n.c.id) ?? null) : null)
    const held = this.focus.kids.length > 0
    this.focus = same(this.focus) ?? next.root
    this.from = same(this.from)
    // news comes every two seconds: what is pointed at stays so while no circle moves away under the pointer
    const pointed = (n: Placed | null): Placed | null => (from.size ? null : same(n))
    this.hover = pointed(this.hover)
    this.tip = pointed(this.tip)
    this.tap = pointed(this.tap)
    if (from.size && !this.calm) {
      for (const [id, [X, Y, R, seen]] of from) Object.assign(next.byId.get(id) as Placed, { X, Y, R, seen })
      this.grow = { at: 0, from }
    } else this.grow = null
    // a circle that the camera is on its way to can have a new place, or none any more
    if (this.flight && !this.flight.free && from.size) this.launch(this.flight.ms - this.flight.at)
    // a single circle that now holds others is looked at as one that holds others
    else if (held !== this.focus.kids.length > 0 && this.focus.depth > 0 && !this.open) this.fly(this.focus)
    this.redraw()
  }
  setPlan(plan: boolean): void {
    if (this.plan === plan) return
    this.plan = plan
    this.redraw()
  }
  /** The circle that lies open beside the picture ('' for none). */
  setPicked(id: string): void {
    if (this.picked === id) return
    this.picked = id
    this.redraw()
  }
  setCalm(calm: boolean): void {
    this.calm = calm
  }
  /** Go to a circle, unless you already stand in it. */
  setAt(id: string): void {
    const n = this.at.byId.get(id) ?? this.at.root
    if (n === this.focus) return
    window.clearTimeout(this.told)
    this.fly(n)
  }
  /** Lay the files of a circle open, change what is lit among them, or (null) close them. */
  setOpen(open: OpenFiles | null): void {
    const was = this.open
    if (!open && !was) return
    this.open = open
    window.clearTimeout(this.told) // the page knows where it stands: a turn of the wheel before this is told no more
    if (open && was && was.id === open.id && was.far === open.far && was.spot.x === open.spot.x && was.spot.y === open.spot.y && was.spot.r === open.spot.r) return this.redraw()
    const n = this.at.byId.get(open?.id ?? this.focus.c.id) ?? this.at.root
    this.there = false
    this.lineT = 0
    this.host.onThere(false)
    if (!open) return this.fly(n)
    this.stand(n)
    this.launch(0, 260, 1700)
  }

  /* ---------- the camera ---------- */
  /** The view in which a circle stands in the middle. */
  private home(n: Placed): Cam {
    return { x: n.x, y: n.y, k: (this.box.fit * (n.kids.length || n.depth === 0 ? 1 : ALONE)) / n.r }
  }
  private spot({ id, far, spot }: OpenFiles): Cam {
    const n = this.at.byId.get(id) ?? this.at.root
    if (far) return this.home(this.at.root)
    const k = spot.r / n.r
    return { x: n.x - (spot.x - this.box.cx) / k, y: n.y - (spot.y - this.box.cy) / k, k }
  }
  /** Where the camera belongs: on the files that lie open, else on the circle you stand in. */
  private goal = (): Cam => (this.open ? this.spot(this.open) : this.home(this.focus))
  /** To its goal, in no less than `least` ms and not before the circles are in their places: until then the goal still moves. */
  private launch(least = 0, ...range: [number, number] | []): void {
    const way = wayBetween(this.cam, this.goal(), this.box.H)
    this.flight = { way, ms: this.calm ? 0 : Math.max(flightMs(way, ...range), least, this.grow ? GROW - this.grow.at : 0), at: 0, free: false }
    this.redraw()
  }
  private look(): Look {
    const still = this.flight !== null
    return { ...this.box, cam: this.cam, focus: this.focus, from: this.from, turn: this.turn, hover: still ? null : this.hover, tip: still ? null : this.tip, tap: still ? null : this.tap, picked: this.at.byId.get(this.picked) ?? null, plan: this.plan, count: this.count, open: this.open, openT: this.openT, lineT: this.lineT, still: this.still }
  }
  private stand(n: Placed): void {
    this.hover = this.tip = this.tap = null
    if (n === this.focus) return
    this.from = this.focus
    this.focus = n
    this.turn = 0
  }
  private fly(n: Placed): void {
    this.stand(n)
    this.launch()
  }
  private single(n: Placed): boolean {
    return this.host.onOpen !== undefined && n.kids.length === 0 && n.depth > 0
  }
  private step(n: Placed): void {
    if (this.single(n)) return this.host.onOpen!(n.c.id)
    window.clearTimeout(this.told)
    if (n !== this.focus) this.host.onStep(n.c.id, false)
    this.fly(n)
  }
  /** The whole again, from wherever the camera is. */
  whole = (): void => this.step(this.at.root)
  /** One step out. */
  out = (): boolean => {
    if (!this.focus.parent) return false
    this.step(this.focus.parent)
    return true
  }
  /** One step in; false when the circle opens beside the picture instead. */
  into = (id: string): boolean => {
    const n = this.at.byId.get(id)
    if (n) this.step(n)
    return Boolean(n && !this.single(n))
  }
  /** The camera `f` times nearer, with the point under (px, py) where it is. Far out, the whole comes back to the middle. */
  private nearer(f: number, px: number, py: number): Cam {
    const { cx, cy, fit } = this.box, c = this.cam, base = fit / WORLD
    let least = WORLD
    for (const n of this.at.byId.values()) least = Math.min(least, n.r)
    const k = clamp(c.k * f, base * 0.94, Math.max(base, fit / least))
    const x = c.x + (px - cx) * (1 / c.k - 1 / k), y = c.y + (py - cy) * (1 / c.k - 1 / k)
    const back = f < 1 ? 1 - smooth(base * 1.02, base * 1.9, k) : 0
    return { k, x: x * (1 - back), y: y * (1 - back) }
  }
  private glide(to: Cam, ms: number): void {
    this.flight = { way: wayBetween(this.cam, to, this.box.H), ms: this.calm ? 0 : ms, at: 0, free: true }
    this.redraw()
  }
  /** The buttons and keys. Between the circles the view goes half of the way to the nearest one, so that something is there to look at. */
  zoom = (f: number): void => {
    const to = this.nearer(f, this.box.cx, this.box.cy), past = (n: Placed): number => Math.hypot(n.x - to.x, n.y - to.y) - n.r
    const next = f > 1 && this.focus.kids.length ? this.focus.kids.reduce((a, b) => (past(b) < past(a) ? b : a)) : null
    if (next && past(next) > 0) [to.x, to.y] = [(to.x + next.x) / 2, (to.y + next.y) / 2]
    this.glide(to, 260)
  }
  wheel(f: number, px: number, py: number): void {
    this.flight = null
    this.still = 0
    this.hover = this.tip = this.tap = null
    this.cam = this.nearer(f, px, py)
    this.refocus(px, py)
  }
  /** Moves the picture under the hand: `from` is the camera at the start of the drag. */
  drag(from: Cam, dx: number, dy: number): void {
    this.flight = null
    this.turn = 1
    this.cam = { k: from.k, x: clamp(from.x - dx / from.k, -WORLD, WORLD), y: clamp(from.y - dy / from.k, -WORLD, WORLD) }
    this.redraw()
  }
  camera = (): Cam => this.cam
  dropped = (): void => this.refocus(this.box.cx, this.box.cy)
  /** Whether the camera left the place that the circle you stand in has by itself. */
  away(): boolean {
    const c = this.cam, h = this.home(this.focus)
    return Math.abs(c.k / h.k - 1) > 0.06 || Math.hypot(c.x - h.x, c.y - h.y) * c.k > 14
  }
  /** After a free move you stand in the smallest circle that fills a good part of the picture there. */
  private refocus(px: number, py: number): void {
    const { cx, cy, fit } = this.box, x = (px - cx) / this.cam.k + this.cam.x, y = (py - cy) / this.cam.k + this.cam.y
    let n = this.at.root
    for (;;) {
      if (n.depth > 0 && openness(n, n.R * this.cam.k, fit) < 0.5) break
      const k = n.kids.find((c) => !this.single(c) && Math.hypot(x - c.X, y - c.Y) <= c.R && c.R * this.cam.k >= fit * (c.kids.length ? 0.62 : 0.39))
      if (!k) break
      n = k
    }
    if (n !== this.focus) {
      this.stand(n)
      // told once the hand rests, so that a long turn of the wheel is one step for the Back button
      window.clearTimeout(this.told)
      this.told = window.setTimeout(() => this.host.onStep(this.focus.c.id, true), 300)
    }
    this.redraw()
  }

  /* ---------- the pointer ---------- */
  /** What a press at a point opens. A mark or a face leads straight to its circle, a circle is one step in, beside it is a step out. */
  private target(px: number, py: number): { go?: Placed | null; files?: Placed; tip?: Placed | null } {
    const f = this.focus, last = this.picture
    const file = last.files.find((s) => s.o > 0.3 && Math.abs(s.x - px) < s.reach + 2 && Math.abs(s.y - py) < 15)
    if (file) return { files: file.node }
    const straight = (n: Placed): Placed | null => (n.kids.length || n.parent === f || n === f || this.single(n) ? n : n.parent)
    const sign = last.signs.find((s) => Math.hypot(s.x - px, s.y - py) < 13)
    if (sign) {
      let a = sign.of[0] as Placed
      for (const n of sign.of) while (!within(n, a)) a = a.parent as Placed
      return { go: a === f ? null : straight(a), tip: sign.of.length > 1 ? null : a }
    }
    const face = last.faces.find((s) => !s.wait && s.size > 14 && Math.hypot(s.x - px, s.y - py) < s.size * 0.6)
    const who = face && this.at.byId.get(face.id)
    if (who) return { go: who === f ? null : straight(who), tip: who }
    const n = hit(this.at, this.look(), px, py, 5)
    if (!n) return { go: f.parent }
    if (n === f) return {}
    if (this.single(n) && n.R * this.cam.k > 14) return { go: n, tip: n }
    let up = f // the smallest circle that holds both
    while (!within(n, up)) up = up.parent as Placed
    if (up === n) return { go: n }
    let go = n
    while (go.parent !== up) go = go.parent as Placed
    return { go, tip: n }
  }
  /** Shows what a press would open; true when there is something. */
  point(px: number, py: number): boolean {
    if (this.flight || this.openT > 0) return false
    const t = this.target(px, py), hover = t.go && !within(this.focus, t.go) ? t.go : null, tip = t.tip ?? hover, tap = t.files ?? null
    if (hover !== this.hover || tip !== this.tip || tap !== this.tap) {
      this.hover = hover
      this.tip = tip
      this.tap = tap
      this.redraw()
    }
    return Boolean(t.go ?? t.files)
  }
  /** A circle that is pointed at in a list beside the picture ('' for none). */
  light(id: string): void {
    const n = this.at.byId.get(id) ?? null
    if (n === this.hover && n === this.tip) return
    this.hover = this.tip = n
    this.tap = null
    this.redraw()
  }
  press(px: number, py: number): void {
    if (this.open) {
      const n = hit(this.at, this.look(), px, py, 8), mine = this.at.byId.get(this.open.id)
      if (!n || !mine || !within(n, mine)) this.host.onShut()
      else if (n !== mine) {
        let k = n
        while (k.parent !== mine) k = k.parent as Placed
        this.host.onFiles(k.c.id)
      }
      return
    }
    const t = this.target(px, py)
    if (t.files) this.host.onFiles(t.files.c.id)
    else if (t.go) this.step(t.go)
  }
}
