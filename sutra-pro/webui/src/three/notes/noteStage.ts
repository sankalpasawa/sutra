import { clamp, ease, flightMs, wayBetween } from '../nest/camera'
import type { Cam, Way } from '../nest/camera'
import { Shapes } from '../nest/shapes'
import type { Inset } from '../nest/stage'
import type { NoteMap } from './noteMap'
import { NAMED, platesOf, setPlate } from './plates'
import type { Plate } from './plates'

/** The words over the canvas, in pixels. */
export interface Said {
  id: string
  name: string
  x: number
  y: number
  /** How wide it may be. */
  w: number
  /** The name of a project as it is set: on one line or two, cut where it is too long. */
  lines?: readonly string[]
  /** It lies over a note: nothing stands behind it, and a press goes through. */
  over?: boolean
  kind: 'round' | 'note' | 'main' | 'tip'
}

/** How large a note is drawn, and the one that many others are linked with. */
const DOT = 3.6, HUB = 5.6, MANY = 3
/** From this room between two notes on, their names stand beside them. */
const ROOM = 78
/** Within this many pixels a press meets a note. */
const REACH = 11

/** The moving part of the picture of the notes: where it is looked at from, what is pointed at, what is lit. It draws only when something
 *  changes, and knows neither React nor Three.js, as the stage of the circles (three/nest/stage.ts). */
export class NoteStage {
  readonly shapes = new Shapes()
  said: Said[] = []
  calm = false
  private cam: Cam = { x: 0, y: 0, k: 1 }
  private box = { W: 0, H: 0, cx: 0, cy: 0, fit: 0 }
  private flight: { way: Way; ms: number; at: number } | null = null
  private hover = -1
  private picked = -1
  private lit: ReadonlySet<string> | null = null
  private near = new Set<number>()
  private raf = 0
  private last = 0
  private listeners = new Set<() => void>()
  private plates: Plate[] = []

  constructor(private map: NoteMap) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
      if (this.listeners.size === 0) {
        cancelAnimationFrame(this.raf)
        this.raf = this.last = 0
      }
    }
  }
  now = (): Said[] => this.said
  redraw = (): void => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
  }
  private frame = (now: number): void => {
    const f = this.flight, dt = this.last ? Math.min(60, now - this.last) : 16
    this.raf = 0
    if (f) {
      f.at += this.calm ? f.ms : dt
      const t = f.ms ? Math.min(1, f.at / f.ms) : 1
      this.cam = f.way.at(ease(t))
      if (t >= 1) this.flight = null
    }
    this.last = this.flight ? now : 0
    this.paint()
    if (this.flight) this.redraw()
  }

  /* ---------- what is given from outside ---------- */
  setMap(map: NoteMap): void {
    if (map === this.map) return
    const id = this.map.dots[this.picked]?.id
    this.map = map
    this.hover = -1
    this.picked = -1
    this.setPicked(id ?? '')
    this.place()
    this.redraw()
  }
  resize(W: number, H: number, inset: Inset): void {
    const fit = Math.max(20, Math.min(W - inset.left - inset.right, H - inset.top - inset.bottom) / 2), was = this.box
    this.box = { W, H, cx: inset.left + (W - inset.left - inset.right) / 2, cy: inset.top + (H - inset.top - inset.bottom) / 2, fit }
    this.cam = { ...this.cam, k: was.fit ? (this.cam.k * fit) / was.fit : fit / this.map.R }
    this.flight = null
    this.place()
    this.paint()
  }
  private place(): void {
    const { W, H, cx, cy } = this.box
    this.plates = this.base > 0 ? platesOf(this.map, this.base, { w: Math.min(cx, W - cx), h: Math.min(cy, H - cy) }) : []
  }
  setPicked(id: string): void {
    const i = id ? this.map.dots.findIndex((d) => d.id === id) : -1
    if (i === this.picked) return
    this.picked = i
    this.near = new Set(i < 0 ? [] : this.map.lines.flatMap((l) => (l.a === i ? [l.b] : l.b === i ? [l.a] : [])))
    this.redraw()
  }
  /** Only these notes stay bright; null lights all of them again. */
  setLit(lit: ReadonlySet<string> | null): void {
    this.lit = lit
    this.redraw()
  }

  /* ---------- the camera ---------- */
  private get base(): number {
    return this.box.fit / this.map.R
  }
  private glide(to: Cam, ms?: number): void {
    const way = wayBetween(this.cam, to, this.box.H)
    this.flight = { way, ms: this.calm ? 0 : (ms ?? flightMs(way)), at: 0 }
    this.hover = -1
    this.redraw()
  }
  whole = (): void => this.glide({ x: 0, y: 0, k: this.base })
  /** One project as large as the view. */
  goRound(id: string): void {
    const o = this.map.rounds.find((r) => r.id === id)
    if (o) this.glide({ x: o.x, y: o.y, k: (this.box.fit * 0.94) / o.r })
  }
  private nearer(f: number, px: number, py: number): Cam {
    const { cx, cy } = this.box, c = this.cam, k = clamp(c.k * f, this.base * 0.9, this.base * 40)
    return { k, x: c.x + (px - cx) * (1 / c.k - 1 / k), y: c.y + (py - cy) * (1 / c.k - 1 / k) }
  }
  zoom = (f: number): void => this.glide(this.nearer(f, this.box.cx, this.box.cy), 240)
  wheel(f: number, px: number, py: number): void {
    this.flight = null
    this.cam = this.nearer(f, px, py)
    this.redraw()
  }
  camera = (): Cam => this.cam
  drag(from: Cam, dx: number, dy: number): void {
    const R = this.map.R
    this.flight = null
    this.cam = { k: from.k, x: clamp(from.x - dx / from.k, -R, R), y: clamp(from.y - dy / from.k, -R, R) }
    this.redraw()
  }
  push = (dx: number, dy: number): void => this.glide({ ...this.cam, x: clamp(this.cam.x + dx / this.cam.k, -this.map.R, this.map.R), y: clamp(this.cam.y + dy / this.cam.k, -this.map.R, this.map.R) }, 160)

  /* ---------- the pointer ---------- */
  private x = (x: number): number => (x - this.cam.x) * this.cam.k + this.box.cx
  private y = (y: number): number => (y - this.cam.y) * this.cam.k + this.box.cy
  private hit(px: number, py: number): number {
    let best = -1, far = REACH
    this.map.dots.forEach((d, i) => {
      const away = Math.hypot(this.x(d.x) - px, this.y(d.y) - py)
      if (away < far) [best, far] = [i, away]
    })
    return best
  }
  /** Names the note under the pointer; true when there is one. */
  point(px: number, py: number): boolean {
    const i = this.flight ? -1 : this.hit(px, py)
    if (i !== this.hover) {
      this.hover = i
      this.redraw()
    }
    return i >= 0
  }
  /** A note that is pointed at in a list beside the picture ('' for none). */
  light(id: string): void {
    const i = id ? this.map.dots.findIndex((d) => d.id === id) : -1
    if (i === this.hover) return
    this.hover = i
    this.redraw()
  }
  /** The name of the project whose circle is at a point, '' beside all of them. */
  roundAt = (px: number, py: number): string => this.map.rounds.find((o) => Math.hypot(this.x(o.x) - px, this.y(o.y) - py) < o.r * this.cam.k)?.name ?? ''
  /** The note at a point, '' for none. */
  noteAt = (px: number, py: number): string => this.map.dots[this.hit(px, py)]?.id ?? ''

  /* ---------- the picture ---------- */
  private seen(x: number, y: number, r: number): boolean {
    return x + r > 0 && y + r > 0 && x - r < this.box.W && y - r < this.box.H
  }
  private paint(): void {
    const { shapes: g, map, cam, lit } = this, zoom = cam.k / this.base, said: Said[] = []
    g.clear()
    const bright = (i: number): boolean => lit === null || lit.has(map.dots[i]!.id)
    if (map.rounds.length > 0) {
      g.disc(this.x(0), this.y(0), map.R * cam.k, 'fg', 0.014)
      g.ring(this.x(0), this.y(0), map.R * cam.k, 'fg', 1, 0.18)
    }
    const room = map.rounds.map((o) => (o.r * cam.k * 1.4) / Math.sqrt(Math.max(1, o.n)))
    map.rounds.forEach((o, i) => {
      const x = this.x(o.x), y = this.y(o.y), F = o.r * cam.k
      if (!this.seen(x, y, F)) return
      g.disc(x, y, F, 'fg', 0.034)
      g.ring(x, y, F, 'fg', 1, 0.26)
      const plate = this.plates[i]
      if (F <= NAMED || !plate) return
      const [across, down, own] = plate.at, { lines, w, h } = setPlate(o.name, F, plate.form)
      said.push({ id: o.id, name: o.name, lines, over: plate.over, x: x + across * F, y: clamp(y + down * F + own * h, h / 2 + 2, this.box.H - h / 2 - 2), w, kind: 'round' })
    })
    const lines = map.rounds.length > 0
    for (const l of map.lines) {
      const a = map.dots[l.a]!, b = map.dots[l.b]!, mine = l.a === this.picked || l.b === this.picked
      const o = !lines ? 1 : mine ? 0.9 : bright(l.a) && bright(l.b) ? (l.cross ? 0.42 : 0.2) : 0.05
      g.stroke(this.x(a.x), this.y(a.y), this.x(b.x), this.y(b.y), lines ? 'fg' : 'idle', lines ? 1 : 1.2, o)
    }
    map.dots.forEach((d, i) => {
      const x = this.x(d.x), y = this.y(d.y)
      if (!this.seen(x, y, 90)) return
      const full = d.round < 0 ? (d.main ? 8 : 5) : (d.links >= MANY ? HUB : DOT) * Math.min(1.8, Math.max(1, zoom ** 0.4))
      const r = d.round < 0 ? full : clamp(room[d.round]! * 0.36, 0.9, full)
      const on = bright(i), linked = this.near.has(i)
      g.disc(x, y, r + (lit && on ? 1 : 0), d.main || d.links >= MANY || linked || (lit && on) ? 'fg' : 'fg2', on ? 1 : 0.16)
      if (i === this.picked) g.ring(x, y, r + 4.5, 'fg', 1.6, 1)
      if (d.round < 0) said.push({ id: d.id, name: d.name, x, y: d.main ? y + 22 : y + (d.y < -30 ? -15 : 16), w: 132, kind: d.main ? 'main' : 'note' })
      else if (on && room[d.round]! > ROOM && i !== this.hover) said.push({ id: d.id, name: d.name, x, y: y + r + 11, w: room[d.round]! * 0.96, kind: 'note' })
      if (i === this.hover && !(d.round < 0)) {
        g.ring(x, y, r + 3.5, 'fg', 1.2, 0.7)
        said.push({ id: d.id, name: d.name, x, y: y - r - 16, w: 300, kind: 'tip' })
      }
    })
    this.said = said
    for (const fn of [...this.listeners]) fn()
  }
}
