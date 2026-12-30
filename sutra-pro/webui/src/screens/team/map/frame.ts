import type { Inset } from '../../../three/nest/stage'

/** Where everything on the Map tab stands, worked out from the room it has. All in pixels; `scene` things count from the top of the circles. */
export interface Frame {
  W: number
  H: number
  /** The height of the circles' part, under the row of functions. */
  scene: number
  you: number
  band: { left: number; right: number }
  /** The middle of each function's face. */
  faces: number[]
  /** The Charter's middle; null when there is no room for it beside the circles. */
  charter: { x: number; y: number } | null
  inset: Inset
  /** The same while the links of a circle lie on the whole map: their card stands at the right at every width. */
  farInset: Inset
  /** The card lies folded at the foot of the picture. */
  folded: boolean
  /** Room to lay the files open beside their circle. */
  near: boolean
  files: { x: number; y: number; r: number; big: number; from: number; to: number; row: number }
}

/** The circles begin this far down: the row of functions is 40 px high. */
export const TOP = 52
const FOOT = 48

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))

export function frameOf(W: number, H: number): Frame {
  const scene = Math.max(120, H - TOP), folded = W < 720, right = W < 640 ? 12 : 32
  const left = Math.round(clamp(208 - (1024 - W) * 0.55, 64, 208)), each = (W - left - right - 34) / 5
  const inset: Inset = {
    left: W < 560 ? 12 : clamp(W - 860, 84, 164),
    right: folded ? right : 324 + right,
    top: 19,
    bottom: folded ? FOOT + 18 : 18,
  }
  const cy = inset.top + (scene - inset.top - inset.bottom) / 2
  const y = Math.round((scene - (folded ? FOOT : 0)) * 0.492), x = Math.round(W * 0.484), r = Math.round(clamp(W * 0.123, 70, 126))
  return {
    W, H, scene, folded, inset,
    farInset: folded ? { ...inset, left: 12, right: 324 + right, bottom: 18 } : inset,
    you: Math.round(left * 0.46),
    band: { left, right },
    faces: [0, 1, 2, 3, 4].map((i) => left + (i + 0.5) * each - 1),
    charter: W < 560 ? null : { x: Math.round(inset.left * 0.476), y: TOP + cy },
    near: W >= 560,
    files: { x, y, r, big: Math.round(r * 1.19), from: x - r - 86, to: x + r + 94, row: clamp((scene - 200) / 6, 36, 46) },
  }
}
