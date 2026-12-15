/* Where the system map's nodes sit (D682). Two layouts of the same graph, both deterministic (the same map always draws the same):
 *
 *   network  the default: a force-directed graph. Lines pull what they join together, nodes push each other apart, each artifact and
 *            workflow drifts toward its place in the order work flows (what a workflow reads to its left, what it makes to its right), the
 *            teams settle beside the workflows they run, and the five system functions hold a ring of their own: Sutra's core.
 *   flow     artifacts and workflows in columns left to right, the teams in a band above their workflows, the Requester and the functions
 *            in a row above that.
 *
 * Pure: no DOM, no randomness. Positions are in layout pixels, y down; each line is a list of points from its producer to its consumer.
 */
import type { SysEdge, SysEdgeKind, SysKind, SysNode, SystemMap } from './systemMap'

export type LayoutMode = 'network' | 'flow'

export const NODE_SIZE: Record<SysKind, { w: number; h: number }> = {
  artifact: { w: 184, h: 58 },
  workflow: { w: 184, h: 48 },
  agent: { w: 168, h: 50 },
  function: { w: 164, h: 54 },
}
const COL = 264
const ROW = 84
const BAND = 120

export interface Placed {
  node: SysNode
  /** Centre of the box, in layout pixels (y down). */
  x: number
  y: number
  w: number
  h: number
}

export interface Routed {
  edge: SysEdge
  points: Array<[number, number]>
}

export interface MapLayout {
  placed: Placed[]
  routed: Routed[]
  width: number
  height: number
  /** Top-left corner of the drawing, so (minX, minY) .. (minX + width, minY + height) holds every box. */
  minX: number
  minY: number
}

const FLOW: ReadonlySet<SysEdgeKind> = new Set(['input', 'output', 'reads'])
const isFlow = (n: SysNode): boolean => n.kind === 'artifact' || n.kind === 'workflow'

/** Each flow node's column: the longest chain of reads and makes before it (a cycle is cut where a depth-first walk meets it again). */
function columns(flow: SysNode[], edges: SysEdge[]): Map<string, number> {
  const out = new Map<string, string[]>()
  for (const e of edges) if (FLOW.has(e.kind)) out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  const state = new Map<string, 0 | 1 | 2>()
  const order: string[] = []
  const keep = new Set<string>()
  const visit = (id: string): void => {
    state.set(id, 1)
    for (const t of out.get(id) ?? []) {
      const s = state.get(t) ?? 0
      if (s === 1) continue // a back edge: cut for the ranking only
      keep.add(`${id}>${t}`)
      if (s === 0) visit(t)
    }
    state.set(id, 2)
    order.push(id)
  }
  for (const n of flow) if (!state.get(n.id)) visit(n.id)
  const col = new Map<string, number>(flow.map((n) => [n.id, 0]))
  for (const id of order.reverse()) for (const t of out.get(id) ?? []) if (keep.has(`${id}>${t}`)) col.set(t, Math.max(col.get(t) ?? 0, (col.get(id) ?? 0) + 1))
  return col
}

/** Spread `xs` (sorted centres) so neighbours are at least `gap` apart, keeping their mean. */
function spread(xs: number[], gap: number): number[] {
  const out = [...xs]
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + gap)
  const shift = (xs.reduce((a, b) => a + b, 0) - out.reduce((a, b) => a + b, 0)) / Math.max(1, out.length)
  return out.map((x) => x + shift)
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** The flow placement: centres by node id, and the column of each flow node. */
function flowPlacement(m: SystemMap): { at: Map<string, { x: number; y: number }>; col: Map<string, number>; flowTop: number } {
  const flow = m.nodes.filter(isFlow)
  const col = columns(flow, m.edges)
  const cols: string[][] = []
  for (const n of flow) (cols[col.get(n.id) ?? 0] ??= []).push(n.id)
  for (let i = 0; i < cols.length; i++) cols[i] ??= []
  const nbr = new Map<string, string[]>()
  for (const e of m.edges) {
    if (!FLOW.has(e.kind)) continue
    nbr.set(e.from, [...(nbr.get(e.from) ?? []), e.to])
    nbr.set(e.to, [...(nbr.get(e.to) ?? []), e.from])
  }
  const pos = new Map<string, number>()
  const index = (): void => cols.forEach((c) => c.forEach((id, i) => pos.set(id, i - (c.length - 1) / 2)))
  index()
  for (let sweep = 0; sweep < 6; sweep++) {
    const range = sweep % 2 === 0 ? cols.map((_, i) => i) : cols.map((_, i) => cols.length - 1 - i)
    for (const i of range) {
      const bary = (id: string): number => {
        const ns = (nbr.get(id) ?? []).filter((x) => pos.has(x) && (col.get(x) ?? 0) !== i)
        return ns.length ? mean(ns.map((x) => pos.get(x) ?? 0)) : (pos.get(id) ?? 0)
      }
      const b = new Map(cols[i].map((id) => [id, bary(id)]))
      cols[i].sort((p, q) => (b.get(p) ?? 0) - (b.get(q) ?? 0) || p.localeCompare(q, undefined, { numeric: true }))
      index()
    }
  }
  const at = new Map<string, { x: number; y: number }>()
  cols.forEach((c, i) => c.forEach((id) => at.set(id, { x: i * COL, y: (pos.get(id) ?? 0) * ROW })))
  const flowTop = Math.min(0, ...flow.map((n) => (at.get(n.id)?.y ?? 0) - NODE_SIZE[n.kind].h / 2))

  // the teams: over the workflows they run
  const teams = m.nodes.filter((n) => n.kind === 'agent' && n.role === 'Team')
  const others = m.nodes.filter((n) => (n.kind === 'agent' && n.role !== 'Team') || n.kind === 'function')
  const meanX = (id: string): number => mean(m.edges.filter((e) => e.from === id && at.has(e.to)).map((e) => at.get(e.to)!.x))
  const teamY = flowTop - BAND
  const tx = teams.map((t) => ({ t, x: meanX(t.id) })).sort((a, b) => a.x - b.x || a.t.label.localeCompare(b.t.label))
  spread(tx.map((a) => a.x), NODE_SIZE.agent.w + 24).forEach((x, i) => at.set(tx[i].t.id, { x, y: teamY }))
  // the Requester and the system functions: one row, centred over the drawing
  const xs = [...at.values()].map((p) => p.x)
  const mid = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0
  const topY = (teams.length ? teamY : flowTop) - BAND
  const step = NODE_SIZE.function.w + 40
  others.forEach((n, i) => at.set(n.id, { x: mid + (i - (others.length - 1) / 2) * step, y: topY }))
  return { at, col, flowTop }
}

/** The network placement: a force simulation seeded with the flow placement (so it is deterministic and keeps the reading order). */
function networkPlacement(m: SystemMap): Map<string, { x: number; y: number }> {
  const seed = flowPlacement(m)
  const ns = m.nodes.map((n, i) => {
    const s = seed.at.get(n.id) ?? { x: 0, y: 0 }
    const { w, h } = NODE_SIZE[n.kind]
    return { n, i, x: s.x, y: s.y, r: Math.hypot(w, h) / 2, ax: null as number | null, ay: null as number | null, k: 0 }
  })
  const idx = new Map(ns.map((p) => [p.n.id, p]))
  // anchors: flow nodes keep their column (x); the functions hold a ring (the system core) above the flow; the Requester sits left of it
  const flowXs = ns.filter((p) => isFlow(p.n)).map((p) => p.x)
  const cx = flowXs.length ? (Math.min(...flowXs) + Math.max(...flowXs)) / 2 : 0
  const coreY = seed.flowTop - 2.6 * BAND
  const fns = ns.filter((p) => p.n.kind === 'function')
  const ring = Math.max(150, fns.length * 46)
  fns.forEach((p, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, fns.length)
    p.ax = cx + ring * Math.cos(a) * 1.35
    p.ay = coreY + ring * Math.sin(a)
    p.x = p.ax
    p.y = p.ay
    p.k = 0.08
  })
  for (const p of ns) {
    if (isFlow(p.n)) {
      p.ax = (seed.col.get(p.n.id) ?? 0) * COL * 0.92
      p.k = 0.05
    } else if (p.n.kind === 'agent' && p.n.role !== 'Team') {
      p.ax = cx - ring * 1.35 - 260
      p.ay = coreY
      p.x = p.ax
      p.y = p.ay
      p.k = 0.06
    }
  }
  const LEN: Record<SysEdgeKind, number> = { input: 230, output: 230, reads: 250, runs: 170, acts: 320, talks: 220 }
  const PULL: Record<SysEdgeKind, number> = { input: 0.05, output: 0.06, reads: 0.03, runs: 0.05, acts: 0.004, talks: 0.01 }
  const links = m.edges.flatMap((e) => {
    const a = idx.get(e.from)
    const b = idx.get(e.to)
    return a && b ? [{ a, b, len: LEN[e.kind], pull: PULL[e.kind] }] : []
  })
  const STEPS = 320
  for (let t = 0; t < STEPS; t++) {
    const temp = 40 * (1 - t / STEPS) + 1
    const fx = new Float64Array(ns.length)
    const fy = new Float64Array(ns.length)
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i]
        const b = ns[j]
        let dx = b.x - a.x
        let dy = b.y - a.y
        let d = Math.hypot(dx, dy)
        if (d < 0.01) {
          // the same spot: part them along a fixed angle (deterministic)
          dx = Math.cos(i + j)
          dy = Math.sin(i + j)
          d = 1
        }
        const room = (a.r + b.r) * 1.15
        const f = 9000 / (d * d) + (d < room ? (room - d) * 0.6 : 0)
        fx[i] -= (dx / d) * f
        fy[i] -= (dy / d) * f
        fx[j] += (dx / d) * f
        fy[j] += (dy / d) * f
      }
    }
    for (const l of links) {
      const dx = l.b.x - l.a.x
      const dy = l.b.y - l.a.y
      const d = Math.max(1, Math.hypot(dx, dy))
      const f = (d - l.len) * l.pull
      fx[l.a.i] += (dx / d) * f
      fy[l.a.i] += (dy / d) * f
      fx[l.b.i] -= (dx / d) * f
      fy[l.b.i] -= (dy / d) * f
    }
    for (const p of ns) {
      if (p.ax !== null) fx[p.i] += (p.ax - p.x) * p.k
      if (p.ay !== null) fy[p.i] += (p.ay - p.y) * p.k
      if (isFlow(p.n)) fy[p.i] += -p.y * 0.004
      const d = Math.hypot(fx[p.i], fy[p.i])
      const s = d > temp ? temp / d : 1
      p.x += fx[p.i] * s
      p.y += fy[p.i] * s
    }
  }
  // no two cards overlap: push the pairs that still do apart along the shorter way out
  for (let pass = 0; pass < 60; pass++) {
    let moved = false
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i]
        const b = ns[j]
        const A = NODE_SIZE[a.n.kind]
        const B = NODE_SIZE[b.n.kind]
        const ox = (A.w + B.w) / 2 + 18 - Math.abs(b.x - a.x)
        const oy = (A.h + B.h) / 2 + 18 - Math.abs(b.y - a.y)
        if (ox <= 0 || oy <= 0) continue
        moved = true
        if (ox < oy) {
          const s = (b.x > a.x || (b.x === a.x && j > i) ? 1 : -1) * (ox / 2 + 0.5)
          a.x -= s
          b.x += s
        } else {
          const s = (b.y > a.y || (b.y === a.y && j > i) ? 1 : -1) * (oy / 2 + 0.5)
          a.y -= s
          b.y += s
        }
      }
    }
    if (!moved) break
  }
  return new Map(ns.map((p) => [p.n.id, { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }]))
}

function cubic(a: [number, number], b: [number, number], c1: [number, number], c2: [number, number], steps = 18): Array<[number, number]> {
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    pts.push([
      u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0],
      u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1],
    ])
  }
  return pts
}

/** Where the line from a box's centre toward (tx, ty) leaves the box. */
function exitPoint(p: Placed, tx: number, ty: number): [number, number] {
  const dx = tx - p.x
  const dy = ty - p.y
  if (dx === 0 && dy === 0) return [p.x, p.y]
  const s = Math.min(Math.abs(dx) > 0 ? p.w / 2 / Math.abs(dx) : Infinity, Math.abs(dy) > 0 ? p.h / 2 / Math.abs(dy) : Infinity)
  return [p.x + dx * s, p.y + dy * s]
}

/** A network line: a gentle curve between the two boxes' edges, bowed to its own left, so a line and its way back never sit on each other. */
function networkLine(a: Placed, b: Placed): Array<[number, number]> {
  const s = exitPoint(a, b.x, b.y)
  const t = exitPoint(b, a.x, a.y)
  const dx = t[0] - s[0]
  const dy = t[1] - s[1]
  const len = Math.max(1, Math.hypot(dx, dy))
  const bow = Math.min(60, len * 0.14)
  const nx = -dy / len
  const ny = dx / len
  const c1: [number, number] = [s[0] + dx / 3 + nx * bow, s[1] + dy / 3 + ny * bow]
  const c2: [number, number] = [s[0] + (2 * dx) / 3 + nx * bow, s[1] + (2 * dy) / 3 + ny * bow]
  return cubic(s, t, c1, c2, 16)
}

/** A flow line: out of the right side, into the left side (agents: out of the bottom, into the top; two of the top row: an arc above). */
function flowLine(a: Placed, b: Placed): Array<[number, number]> {
  const top = (p: Placed): boolean => !isFlow(p.node)
  if (top(a) && top(b) && Math.abs(a.y - b.y) < 1) {
    const s: [number, number] = [a.x, a.y - a.h / 2]
    const t: [number, number] = [b.x, b.y - b.h / 2]
    const lift = 30 + Math.abs(a.x - b.x) * 0.18 + (a.x > b.x ? 14 : 0)
    return cubic(s, t, [s[0], s[1] - lift], [t[0], t[1] - lift])
  }
  if (top(a)) {
    const s: [number, number] = [a.x, a.y + a.h / 2]
    const t: [number, number] = [b.x, b.y - b.h / 2]
    const dy = Math.max(40, (t[1] - s[1]) / 2)
    return cubic(s, t, [s[0], s[1] + dy], [t[0], t[1] - dy])
  }
  const s: [number, number] = [a.x + a.w / 2, a.y]
  const t: [number, number] = [b.x - b.w / 2, b.y]
  const dx = Math.max(60, Math.abs(t[0] - s[0]) / 2)
  return cubic(s, t, [s[0] + dx, s[1]], [t[0] - dx, t[1]])
}

/** The map laid out in `mode`: every node placed, every line routed. */
export function layoutMap(m: SystemMap, mode: LayoutMode = 'network'): MapLayout {
  const at = mode === 'flow' ? flowPlacement(m).at : networkPlacement(m)
  const placed = new Map<string, Placed>()
  for (const n of m.nodes) {
    const p = at.get(n.id) ?? { x: 0, y: 0 }
    placed.set(n.id, { node: n, x: p.x, y: p.y, ...NODE_SIZE[n.kind] })
  }
  const routed: Routed[] = []
  for (const e of m.edges) {
    const a = placed.get(e.from)
    const b = placed.get(e.to)
    if (a && b) routed.push({ edge: e, points: mode === 'flow' ? flowLine(a, b) : networkLine(a, b) })
  }
  const all = [...placed.values()]
  if (!all.length) return { placed: [], routed, width: 0, height: 0, minX: 0, minY: 0 }
  const pts = routed.flatMap((r) => r.points)
  const minX = Math.min(...all.map((p) => p.x - p.w / 2), ...pts.map((p) => p[0]))
  const maxX = Math.max(...all.map((p) => p.x + p.w / 2), ...pts.map((p) => p[0]))
  const minY = Math.min(...all.map((p) => p.y - p.h / 2), ...pts.map((p) => p[1]))
  const maxY = Math.max(...all.map((p) => p.y + p.h / 2), ...pts.map((p) => p[1]))
  return { placed: all, routed, width: maxX - minX, height: maxY - minY, minX, minY }
}
