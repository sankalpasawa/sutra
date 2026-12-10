/* The workflow graph of a team's run (P149, D626): `graph.json` in the run folder, written by the engine after every save of its workflows
 * (engine/waves.py `build_graph`). Read through the run's own file route:
 *
 *    GET /api/artifact?name=graph.json&dept=[&run=]     the file's text (fetchFileText); 404 for a run that has none (older runs)
 */
import { fetchFileText } from './teamResult'

export interface RunGraphNode {
  id: string
  name: string
  status: string
  level: number | null
  writes: string[]
  alone: boolean
}

export type RunGraphEdge =
  | { type: 'needs'; from: string; to: string }
  | { type: 'revises'; from: string; to: string }
  | { type: 'conflict'; a: string; b: string; why: string }

export interface RunWave {
  wave: number
  members: string[]
  rounds: number
  seconds: number
  builderSeconds: number
  savedSeconds: number
}

export interface RunGraph {
  nodes: RunGraphNode[]
  edges: RunGraphEdge[]
  cycles: string[][]
  /** How many builders the run lets work at the same time (1: one at a time). */
  cap: number
  waves: RunWave[]
  /** The wave building now (its members and the ones whose calls run), while it runs; null otherwise. */
  live: { wave: number; members: string[]; running: string[] } | null
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** graph/1 as the screens use it; anything else (another schema, no nodes) is null. Unknown edge types are dropped. */
export function parseRunGraph(raw: unknown): RunGraph | null {
  const d = obj(raw)
  if (d.schema !== 'graph/1' || !Array.isArray(d.nodes)) return null
  const nodes: RunGraphNode[] = d.nodes
    .map(obj)
    .filter((n) => str(n.id))
    .map((n) => ({
      id: str(n.id),
      name: str(n.name),
      status: str(n.status),
      level: typeof n.level === 'number' ? n.level : null,
      writes: strs(n.writes),
      alone: n.alone === true,
    }))
  const edges: RunGraphEdge[] = []
  for (const e of Array.isArray(d.edges) ? d.edges.map(obj) : []) {
    if ((e.type === 'needs' || e.type === 'revises') && str(e.from) && str(e.to)) edges.push({ type: e.type, from: str(e.from), to: str(e.to) })
    else if (e.type === 'conflict' && str(e.a) && str(e.b)) edges.push({ type: 'conflict', a: str(e.a), b: str(e.b), why: str(e.why) })
  }
  const waves: RunWave[] = (Array.isArray(d.waves) ? d.waves.map(obj) : []).map((w) => ({
    wave: num(w.wave),
    members: strs(w.members),
    rounds: num(w.rounds),
    seconds: num(w.seconds),
    builderSeconds: num(w.builder_seconds),
    savedSeconds: num(w.saved_seconds),
  }))
  return {
    nodes,
    edges,
    cycles: Array.isArray(d.cycles) ? d.cycles.map(strs) : [],
    cap: Math.max(1, num(d.cap, 1)),
    waves,
    live: d.live && typeof d.live === 'object' ? { wave: num(obj(d.live).wave), members: strs(obj(d.live).members), running: strs(obj(d.live).running) } : null,
  }
}

/** GET the run's graph.json; null when the run has none or it cannot be read. */
export async function getRunGraph(dept: string, run?: string): Promise<RunGraph | null> {
  try {
    return parseRunGraph(JSON.parse(await fetchFileText(dept, 'graph.json', run)))
  } catch {
    return null
  }
}
