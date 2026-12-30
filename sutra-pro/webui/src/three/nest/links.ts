import { clamp, ease } from './camera'
import { rimWidth } from './names'
import type { Placed, Placement } from './pack'
import type { Look, OpenFiles, Picture } from './picture'
import type { Ink, Shapes } from './shapes'

/** The lines of the files that lie open: up close to the words beside the circle, or as bows over the whole picture. */

/** The lines of the near view. They come from the left: first what went in, then what came out. */
export function near(g: Shapes, v: Look): void {
  const { lines, diamonds } = v.open as OpenFiles
  const xs = [...lines.flatMap((l) => [l.x0, l.x1]), ...diamonds.map((d) => d.x)]
  if (xs.length === 0) return
  const from = Math.min(...xs), reach = from + (Math.max(...xs) - from + 6) * ease(v.lineT)
  const STEPS = 28
  for (const l of [...lines].sort((a, b) => Number(a.on) - Number(b.on))) {
    const bend = Math.max(24, (l.x1 - l.x0) * 0.5), ink: Ink = l.on ? 'fg2' : 'line-far', width = l.on ? 1.4 : 1.2
    const curve = (t: number): [number, number] => {
      const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
      return [a * l.x0 + b * (l.x0 + bend) + c * (l.x1 - bend) + d * l.x1, (a + b) * l.y0 + (c + d) * l.y1]
    }
    let [px, py] = curve(0), run = 0
    for (let i = 1; i <= STEPS; i++) {
      const [x, y] = curve(i / STEPS)
      if (x > reach) break
      g.stroke(px, py, x, y, ink, width, v.openT, run, l.dash ? [4, 4] : undefined)
      run += Math.hypot(x - px, y - py)
      px = x
      py = y
    }
    if (l.x1 <= reach) for (const s of [-1, 1]) g.stroke(l.x1 - 5, l.y1 + 4 * s, l.x1, l.y1, ink, l.on ? 1.6 : 1.4, v.openT)
  }
  for (const d of diamonds) if (d.x <= reach) g.diamond(d.x, d.y, d.made, v.openT)
}

/** The same links on the whole picture: a bow from the maker to each reader, and the name of each end where there is room. */
export function bows(g: Shapes, at: Placement, v: Look, out: Picture, sx: (x: number) => number, sy: (y: number) => number): void {
  const { id, links } = v.open as OpenFiles, o = v.openT, k = v.cam.k
  const named = new Map<string, Placed>()
  const me = at.byId.get(id)
  if (me) named.set(id, me)
  for (const l of [...links].sort((a, b) => Number(a.on) - Number(b.on))) {
    const p = at.byId.get(l.from), q = at.byId.get(l.to)
    if (!p || !q) continue
    const x0 = sx(p.X), y0 = sy(p.Y), x1 = sx(q.X), y1 = sy(q.Y), d = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / d, uy = (y1 - y0) / d
    const bend = Math.min(70, d * 0.22), r0 = Math.max(3, p.R * k) + 2, r1 = Math.max(3, q.R * k) + 4
    const mx = (x0 + x1) / 2 - uy * bend, my = (y0 + y1) / 2 + ux * bend, t0 = Math.atan2(my - y0, mx - x0), t1 = Math.atan2(y1 - my, x1 - mx)
    const ax = x0 + Math.cos(t0) * r0, ay = y0 + Math.sin(t0) * r0, bx = x1 - Math.cos(t1) * r1, by = y1 - Math.sin(t1) * r1
    const ink: Ink = l.on ? 'fg2' : 'line-far'
    let px = ax, py = ay
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t, x = u * u * ax + 2 * u * t * mx + t * t * bx, y = u * u * ay + 2 * u * t * my + t * t * by
      g.stroke(px, py, x, y, ink, 1.4, o)
      px = x
      py = y
    }
    for (const s of [-0.5, 0.5]) g.stroke(bx - Math.cos(t1 + s) * 7, by - Math.sin(t1 + s) * 7, bx, by, ink, 1.4, o)
    if (l.on) {
      named.set(l.from, p)
      named.set(l.to, q)
    }
  }
  const all = [...named.values()]
  for (const n of all) g.ring(sx(n.X), sy(n.Y), Math.max(4, n.R * k) + (n === me ? 3 : 1), 'fg', n === me ? 2.2 : 1.2, (n === me ? 1 : 0.8) * o)
  const kept = all.map((n) => {
    const r = Math.max(4, n.R * k) * 0.8
    return [sx(n.X) - r, sy(n.Y) - r, sx(n.X) + r, sy(n.Y) + r] as const
  })
  // a name that already stands in its circle is not said twice
  for (const n of all) {
    if (out.inside.some((i) => i.id === n.c.id && i.o > 0.5)) continue
    const name = { id: n.c.id, tag: n.c.tag, name: n.c.name, done: false }, w = rimWidth(name) + 14, r = Math.max(4, n.R * k), cx = sx(n.X), cy = sy(n.Y), side = w / 2 + r + 5
    const free = (dx: number, dy: number): readonly [number, number, number, number] | null => {
      const x = clamp(cx + dx, w / 2, Math.max(w / 2, v.edge - w / 2)), y = cy + dy, b = [x - w / 2, y - 10, x + w / 2, y + 10] as const
      return y > 14 && y < v.H - 14 && !kept.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) ? b : null
    }
    const outward = cx < v.cx ? -1 : 1
    const b = free(0, -r - 13) ?? free(0, r + 13) ?? free(outward * side, 0) ?? free(-outward * side, 0)
    if (!b) continue
    kept.push(b)
    out.rims.push({ ...name, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, o })
  }
}
