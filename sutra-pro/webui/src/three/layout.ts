import type { GraphData } from '../api/types'

export type Vec3 = [number, number, number]

/** A deterministic 3D force-directed layout (Fruchterman–Reingold-ish). Small
 *  graphs only (runs once in a useMemo). Seeded spherical init → same input,
 *  same layout, so the view is stable across renders. */
export function layout3D(data: GraphData, opts: { iterations?: number; k?: number } = {}): Record<string, Vec3> {
  const iterations = opts.iterations ?? 140
  const k = opts.k ?? 2.3
  const nodes = data.nodes
  const n = nodes.length
  const idx = new Map(nodes.map((node, i) => [node.id, i]))

  // seeded spherical (Fibonacci) init
  const pos: Vec3[] = nodes.map((_, i) => {
    const t = (i + 0.5) / Math.max(1, n)
    const phi = Math.acos(1 - 2 * t)
    const theta = Math.PI * (1 + Math.sqrt(5)) * i
    const r = 3
    return [r * Math.sin(phi) * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi)]
  })

  const edges = data.edges
    .map((e) => [idx.get(e.source), idx.get(e.target)] as const)
    .filter((pair): pair is readonly [number, number] => pair[0] !== undefined && pair[1] !== undefined)

  for (let it = 0; it < iterations; it++) {
    const disp: Vec3[] = nodes.map(() => [0, 0, 0])

    // repulsion between every pair
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i][0] - pos[j][0]
        const dy = pos[i][1] - pos[j][1]
        const dz = pos[i][2] - pos[j][2]
        const d2 = dx * dx + dy * dy + dz * dz || 0.01
        const d = Math.sqrt(d2)
        const f = (k * k) / d2
        const ux = dx / d
        const uy = dy / d
        const uz = dz / d
        disp[i][0] += ux * f
        disp[i][1] += uy * f
        disp[i][2] += uz * f
        disp[j][0] -= ux * f
        disp[j][1] -= uy * f
        disp[j][2] -= uz * f
      }
    }

    // spring attraction along edges
    for (const [a, b] of edges) {
      const dx = pos[a][0] - pos[b][0]
      const dy = pos[a][1] - pos[b][1]
      const dz = pos[a][2] - pos[b][2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01
      const f = (d * d) / k
      const ux = dx / d
      const uy = dy / d
      const uz = dz / d
      disp[a][0] -= ux * f
      disp[a][1] -= uy * f
      disp[a][2] -= uz * f
      disp[b][0] += ux * f
      disp[b][1] += uy * f
      disp[b][2] += uz * f
    }

    // integrate with cooling + gentle centering pull
    const temp = 0.9 * (1 - it / iterations) + 0.05
    for (let i = 0; i < n; i++) {
      const dl = Math.sqrt(disp[i][0] ** 2 + disp[i][1] ** 2 + disp[i][2] ** 2) || 0.01
      const step = Math.min(dl, temp)
      pos[i][0] += (disp[i][0] / dl) * step - pos[i][0] * 0.02
      pos[i][1] += (disp[i][1] / dl) * step - pos[i][1] * 0.02
      pos[i][2] += (disp[i][2] / dl) * step - pos[i][2] * 0.02
    }
  }

  const out: Record<string, Vec3> = {}
  nodes.forEach((node, i) => {
    out[node.id] = pos[i]
  })
  return out
}

/** Flatten a 3D layout to 2D (drop z) and fit it into a `size`×`size` box with
 *  padding — used by the reduced-motion SVG fallback. */
export function project2D(pos: Record<string, Vec3>, size = 300, pad = 34): Record<string, [number, number]> {
  const entries = Object.entries(pos)
  if (entries.length === 0) return {}
  const xs = entries.map(([, p]) => p[0])
  const ys = entries.map(([, p]) => p[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanX = maxX - minX || 1
  const spanY = maxY - minY || 1
  const span = Math.max(spanX, spanY)
  const out: Record<string, [number, number]> = {}
  for (const [id, p] of entries) {
    const x = pad + ((p[0] - minX) / span) * (size - 2 * pad) + (size - 2 * pad - ((spanX / span) * (size - 2 * pad))) / 2
    const y = pad + ((p[1] - minY) / span) * (size - 2 * pad) + (size - 2 * pad - ((spanY / span) * (size - 2 * pad))) / 2
    out[id] = [x, y]
  }
  return out
}
