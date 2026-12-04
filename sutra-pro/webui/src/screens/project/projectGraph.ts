/* The step graph layout — ported from project_view.js `drawGraph` (D383). Pure: nodes + edges +
 * depths in, a {width, height, boxes, lines} layout out. The SVG itself is drawn by StepGraph.tsx.
 * Steps sit in columns by how far they are from the start; a line per "comes after", a dashed one
 * per "shares files, so waits". */
import type { ProjectEdge, ProjectNode } from '../../api/project'
import { depths, nodeName } from '../../api/project'
import { STATE_WORDS, word } from './projectText'

export const BOX = { w: 150, h: 42, gx: 50, gy: 16 }

const short = (text: string, n: number): string =>
  text.length > n ? text.slice(0, n - 1).trimEnd() + '…' : text

export interface GraphBox {
  id: string
  x: number
  y: number
  name: string
  short: string
  state: string
  stateLabel: string
}
export interface GraphLine {
  x1: number
  y1: number
  x2: number
  y2: number
  conflict: boolean
}
export interface GraphLayout {
  width: number
  height: number
  boxes: GraphBox[]
  lines: GraphLine[]
}

/** The layout for one orientation. `vertical` lays depth top-to-bottom (the phone view); otherwise
 *  left-to-right. `asking` is the set of step ids waiting on an owner answer. */
export function layout(
  nodes: ProjectNode[],
  edges: ProjectEdge[],
  deep: Record<string, number>,
  vertical: boolean,
  asking: Record<string, boolean>,
): GraphLayout {
  const rows: Record<number, number> = {}
  const place: Record<string, { x: number; y: number }> = {}
  nodes.forEach((n) => {
    const d = deep[n.id] || 0
    rows[d] = (rows[d] || 0) + 1
    const along = d * (vertical ? BOX.h + BOX.gx : BOX.w + BOX.gx)
    const across = (rows[d] - 1) * (vertical ? BOX.w + BOX.gy : BOX.h + BOX.gy)
    place[n.id] = vertical ? { x: across, y: along } : { x: along, y: across }
  })
  const depthCount = Object.keys(rows).length
  const widest = Math.max(1, ...Object.keys(rows).map((k) => rows[Number(k)]))
  const width = vertical
    ? widest * BOX.w + (widest - 1) * BOX.gy
    : depthCount * BOX.w + (depthCount - 1) * BOX.gx
  const height = vertical
    ? depthCount * BOX.h + (depthCount - 1) * BOX.gx
    : widest * BOX.h + (widest - 1) * BOX.gy
  const lines: GraphLine[] = edges
    .filter((e) => e && place[e.from] && place[e.to])
    .map((e) => {
      const a = place[e.from]
      const b = place[e.to]
      const ends = vertical
        ? [a.x + BOX.w / 2, a.y + BOX.h, b.x + BOX.w / 2, b.y]
        : [a.x + BOX.w, a.y + BOX.h / 2, b.x, b.y + BOX.h / 2]
      return { x1: ends[0], y1: ends[1], x2: ends[2], y2: ends[3], conflict: e.kind === 'conflict' }
    })
  const boxes: GraphBox[] = nodes.map((n) => {
    const at = place[n.id]
    const name = nodeName(n)
    return {
      id: n.id,
      x: at.x,
      y: at.y,
      name,
      short: short(name, 21),
      state: n.state,
      stateLabel: asking[n.id] ? 'Waiting for your answer' : word(STATE_WORDS, n.state, ''),
    }
  })
  return { width: Math.max(width, BOX.w), height: Math.max(height, BOX.h), boxes, lines }
}

/** Both orientations for a set of steps, with the planner dropped (it is not a step). */
export function graphLayouts(
  nodes: ProjectNode[],
  edges: ProjectEdge[],
  asking: Record<string, boolean>,
): { horizontal: GraphLayout; vertical: GraphLayout; count: number } | null {
  const steps = nodes.filter((n) => n.role !== 'planner')
  if (steps.length === 0) return null
  const deep = depths(steps, edges)
  return {
    horizontal: layout(steps, edges, deep, false, asking),
    vertical: layout(steps, edges, deep, true, asking),
    count: steps.length,
  }
}
