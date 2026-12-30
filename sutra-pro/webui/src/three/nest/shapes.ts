/** What the canvas is asked to paint: a list of simple shapes in screen pixels, in the order they lie over each other. One shape is 14
 *  numbers, so the whole picture goes to the graphics card in one piece (NestCanvas). Colours are names here; the canvas reads the tokens. */
export const INKS = ['bg', 'card', 'fg', 'fg2', 'muted', 'idle', 'ok', 'warn', 'bad', 'face-builder', 'face-eye', 'face-edge', 'line-far', 'primary'] as const
export type Ink = (typeof INKS)[number]
const INK = Object.fromEntries(INKS.map((n, i) => [n, i])) as Record<Ink, number>

/** The kinds of shape, as the shader knows them. */
export const KIND = { disc: 0, done: 1, stop: 2, off: 3, diamond: 4, face: 5, stroke: 6 } as const
export const SIZE = 14

export class Shapes {
  data = new Float32Array(SIZE * 256)
  count = 0

  clear(): void {
    this.count = 0
  }
  private add(kind: number, x: number, y: number, r: number, fill: Ink, fo: number, line: Ink, lo: number, width: number, on: number, off: number, start: number, cos: number, sin: number): void {
    const i = this.count * SIZE
    if (i + SIZE > this.data.length) {
      const more = new Float32Array(this.data.length * 2)
      more.set(this.data)
      this.data = more
    }
    this.data.set([x, y, r, kind, INK[fill], fo, INK[line], lo, width, on, off, start, cos, sin], i)
    this.count++
  }
  disc(x: number, y: number, r: number, ink: Ink, o: number): void {
    if (o > 0.002) this.add(KIND.disc, x, y, r, ink, o, ink, 0, 0, 0, 0, 0, 1, 0)
  }
  /** `dash`: [drawn, open], in pixels along the edge. */
  ring(x: number, y: number, r: number, ink: Ink, width: number, o: number, dash?: readonly [number, number]): void {
    if (o > 0.004) this.add(KIND.disc, x, y, r, ink, 0, ink, o, width, dash?.[0] ?? 0, dash?.[1] ?? 0, 0, 1, 0)
  }
  /** The first part of an edge (0 to 1), from twelve o'clock on. */
  arc(x: number, y: number, r: number, ink: Ink, width: number, o: number, part: number): void {
    const all = Math.PI * 2 * r
    if (o > 0.004 && part > 0) this.add(KIND.disc, x, y, r, ink, 0, ink, o, width, all * part, all * (1 - part), all / 4, 1, 0)
  }
  /** A mark that fills its place by itself: done, stopped, off, or a builder's face that stands still. */
  mark(kind: 'done' | 'stop' | 'off' | 'face', x: number, y: number, r: number, o: number): void {
    if (o <= 0.01) return
    if (kind === 'face') this.add(KIND.face, x, y, r, 'face-builder', o, 'face-eye', o, 0, 0, 0, 0, 1, 0)
    else this.add(KIND[kind], x, y, r, kind === 'done' ? 'ok' : 'bg', o, kind === 'done' ? 'bg' : kind === 'stop' ? 'muted' : 'idle', o, 0, 0, 0, 0, 1, 0)
  }
  /** A file: full when it is made, open while its workflow is at work. */
  diamond(x: number, y: number, made: boolean, o: number): void {
    if (o > 0.01) this.add(KIND.diamond, x, y, 5, made ? 'fg2' : 'bg', o, made ? 'fg2' : 'fg', o, 1.5, 0, 0, 0, 1, 0)
  }
  /** A straight piece of a line; `start` is how far along the line it begins, so that a broken line stays even round a bend. */
  stroke(x0: number, y0: number, x1: number, y1: number, ink: Ink, width: number, o: number, start = 0, dash?: readonly [number, number]): void {
    const d = Math.hypot(x1 - x0, y1 - y0)
    if (o > 0.01 && d > 0) this.add(KIND.stroke, (x0 + x1) / 2, (y0 + y1) / 2, d / 2, ink, 0, ink, o, width, dash?.[0] ?? 0, dash?.[1] ?? 0, start, (x1 - x0) / d, (y1 - y0) / d)
  }
}
