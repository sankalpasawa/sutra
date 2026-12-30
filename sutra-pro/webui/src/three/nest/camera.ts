/** Where the picture is looked at from, and the way from one place to another. Pure. */
export interface Cam {
  /** The point of the world that stands in the middle of the view. */
  x: number
  y: number
  /** Pixels for one unit of the world. */
  k: number
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v)
/** The same view with `k` pixels for a unit: the point that lies (dx, dy) pixels beside its middle stays where it is. */
export const scaled = (c: Cam, k: number, dx: number, dy: number): Cam => ({ k, x: c.x + dx * (1 / c.k - 1 / k), y: c.y + dy * (1 / c.k - 1 / k) })
/** The view after the picture was pulled by (dx, dy) pixels; its middle stays within `R` of the world's. */
export const pulled = (from: Cam, dx: number, dy: number, R: number): Cam => ({ k: from.k, x: clamp(from.x - dx / from.k, -R, R), y: clamp(from.y - dy / from.k, -R, R) })
export const ease = (t: number): number => {
  const c = clamp(t, 0, 1)
  return c * c * (3 - 2 * c)
}
/** 0 up to `a`, 1 from `b` on, and a soft way between them. */
export const smooth = (a: number, b: number, v: number): number => ease((v - a) / (b - a))

export interface Way {
  /** How long the way is to the eye; a flight takes 480 ms for one of it. */
  length: number
  at: (t: number) => Cam
}

const PACE = 1.25
/** The way from one view to another for a window `H` high: out a little, across, and in, at an even pace (van Wijk and Nuij, 2003). */
export function wayBetween(a: Cam, b: Cam, H: number): Way {
  const w0 = H / a.k, w1 = H / b.k, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy)
  if (d < w1 * 1e-3) {
    const s = Math.log(w1 / w0) / PACE
    return { length: Math.abs(s), at: (t) => (t >= 1 ? b : { x: a.x + dx * t, y: a.y + dy * t, k: H / (w0 * Math.exp(PACE * s * t)) }) }
  }
  const p2 = PACE * PACE, p4 = p2 * p2
  const b0 = (w1 * w1 - w0 * w0 + p4 * d * d) / (2 * w0 * p2 * d)
  const b1 = (w1 * w1 - w0 * w0 - p4 * d * d) / (2 * w1 * p2 * d)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), s = (r1 - r0) / PACE
  return {
    length: Math.abs(s),
    at: (t) => {
      if (t >= 1) return b
      const r = PACE * t * s + r0, u = (w0 / (p2 * d)) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0))
      return { x: a.x + u * dx, y: a.y + u * dy, k: (H * Math.cosh(r)) / (w0 * Math.cosh(r0)) }
    },
  }
}
export const flightMs = (way: Way, least = 420, most = 2600): number => (way.length < 1e-3 ? 0 : clamp(way.length * 480, least, most))
