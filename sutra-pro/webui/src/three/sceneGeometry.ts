/** sceneGeometry — the pure maths of the Agent Org scenes (WorkflowScene, OrgChartScene): where a laid-out box lives in the world, how an
 *  edge's path becomes a polyline, how far the camera sits to show the drawing, and how it pans to reveal a node. No Three.js, no DOM,
 *  so it is unit-tested. The world is the layout's page flipped (layout y grows down, world y grows up) and centred on the origin,
 *  1 world unit = 1 layout pixel, so a node keeps the size graphLayout gave it. */

export const FOV = 40
/** The scene never shows the drawing smaller than this fraction of its natural size (Fit stops here; the person can still zoom out). */
export const MIN_FIT_SCALE = 0.4
const FIT_MARGIN = 1.08

export type Pt = [number, number]

/** The layout page (y down, origin top left) -> the world (y up, origin at the middle of the page). */
export const toWorld = (page: { width: number; height: number }, x: number, y: number): Pt => [x - page.width / 2, page.height / 2 - y]

/** The centre of a laid-out box, in the world. */
export const centreOf = (page: { width: number; height: number }, box: { x: number; y: number; w: number; h: number }): Pt => toWorld(page, box.x + box.w / 2, box.y + box.h / 2)

const NUMBER = /-?\d+(?:\.\d+)?/g

/** The points of an edge path as graphLayout writes it ("Mx,y Cx,y x,y x,y": one cubic), sampled into `steps` + 1 points, in layout
 *  coordinates. A path that is not that shape gives no points (nothing is drawn rather than a wrong line). */
export function sampleCubic(d: string, steps = 18): Pt[] {
  const n = (d.match(NUMBER) ?? []).map(Number)
  if (n.length !== 8 || n.some((v) => !Number.isFinite(v))) return []
  const [x0, y0, x1, y1, x2, y2, x3, y3] = n
  const out: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3])
  }
  return out
}

/** The direction (radians) the last segment of a polyline points, for the arrow head. */
export function endAngle(points: Pt[]): number {
  if (points.length < 2) return 0
  const [ax, ay] = points[points.length - 2]
  const [bx, by] = points[points.length - 1]
  return Math.atan2(by - ay, bx - ax)
}

const halfTan = (fovDeg: number): number => Math.tan((fovDeg * Math.PI) / 360)

/** The camera's distance that shows the whole drawing in a viewport of `view` pixels: its natural size when it fits, smaller (down to
 *  MIN_FIT_SCALE) when it does not. The scale is pixels on screen per layout pixel. */
export function fitView(page: { width: number; height: number }, view: { w: number; h: number }, fovDeg = FOV): { distance: number; scale: number } {
  const vw = Math.max(1, view.w)
  const vh = Math.max(1, view.h)
  const all = Math.min(vw / (Math.max(1, page.width) * FIT_MARGIN), vh / (Math.max(1, page.height) * FIT_MARGIN))
  const scale = Math.min(1, Math.max(MIN_FIT_SCALE, all))
  return { distance: vh / (2 * halfTan(fovDeg) * scale), scale }
}

/** How far to slide the camera so `box` (world units, centre + size) is inside the view with `margin` to spare; 0 when it already is. */
export function revealShift(
  cam: { x: number; y: number; z: number },
  view: { w: number; h: number },
  box: { cx: number; cy: number; w: number; h: number },
  margin: number,
  fovDeg = FOV,
): { dx: number; dy: number } {
  const halfH = cam.z * halfTan(fovDeg)
  const halfW = halfH * (Math.max(1, view.w) / Math.max(1, view.h))
  const room = (half: number, centre: number, extent: number, at: number): number => {
    const lo = centre - extent / 2 - margin
    const hi = centre + extent / 2 + margin
    if (lo < at - half) return lo - (at - half)
    if (hi > at + half) return hi - (at + half)
    return 0
  }
  return { dx: room(halfW, box.cx, box.w, cam.x), dy: room(halfH, box.cy, box.h, cam.y) }
}
