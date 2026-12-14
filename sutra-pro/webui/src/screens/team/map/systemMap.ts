/* The system map of a run (D638): the run's map/1 (GET /api/map) read as Artifact -> Workflow -> Artifact, with the agents that run the
 * workflows and act on the artifacts. Code only, no guessing: every node and every line comes from a record the engine's map carries, and a
 * relationship the run did not record is not drawn. Pure functions, so the screen and the tests share them.
 *
 *   artifact  a map node of kind `work` (the Charter, a document, a spec, the site, a send)
 *   workflow  an entry of the map's `workflows` (W-n): what it reads, what it made, the artifact it sits on
 *   agent     the Requester (`person`), the five engine agents (`function`), and each team persona that ran a step (`engine.persona`)
 *
 *   input   artifact -> workflow    a read recorded into a team's step (`readers`), or a workflow's `reads` of a workflow that made an artifact
 *   output  workflow -> artifact    the workflow's `out`, else the artifact it sits on (`box`)
 *   reads   workflow -> workflow    a recorded read of a workflow that made no artifact on the map
 *   runs    agent -> workflow       the team persona of a step and the step's workflows
 *   acts    agent -> artifact       a `speaks_to` line from an agent to an artifact (wrote the charter, calls, audits)
 *   talks   agent -> agent          a `speaks_to` line between agents (message counts)
 */
import type { MapNode, MapWorkflow, RunMap } from '../../../api/runMap'

export type SysKind = 'artifact' | 'workflow' | 'agent'
export type SysEdgeKind = 'input' | 'output' | 'reads' | 'runs' | 'acts' | 'talks'
/** The status as the map paints it. */
export type Tone = 'done' | 'running' | 'waiting' | 'warn' | 'fault' | 'planned' | 'idle'

export interface SysNode {
  id: string
  kind: SysKind
  /** artifact: its tag (Charter, PRD, Spec, Site, Send); workflow: its W-n; agent: Requester, Engine agent or Team. */
  role: string
  label: string
  status: string
  tone: Tone
  /** The status in words. */
  statusText: string
  detail: string
  facts: Array<[string, string]>
}

export interface SysEdge {
  id: string
  from: string
  to: string
  kind: SysEdgeKind
  label: string
  source: string
}

export interface SystemMap {
  nodes: SysNode[]
  edges: SysEdge[]
  notRecorded: string[]
}

export const KIND_LABEL: Record<SysKind, string> = { artifact: 'Artifact', workflow: 'Workflow', agent: 'Agent' }
export const EDGE_LABEL: Record<SysEdgeKind, string> = {
  input: 'artifact read by a workflow',
  output: 'workflow makes an artifact',
  reads: 'workflow reads a workflow (no artifact recorded)',
  runs: 'agent runs a workflow',
  acts: 'agent works on an artifact',
  talks: 'agents message each other',
}

const TONE_OF: Record<string, Tone> = {
  filed: 'done',
  done: 'done',
  closed: 'done',
  running: 'running',
  leased: 'running',
  waiting: 'waiting',
  waiting_on_you: 'waiting',
  held: 'planned',
  done_unchecked: 'warn',
  left_open: 'warn',
  fault: 'fault',
  failed: 'fault',
  verify_failed: 'fault',
  not_made: 'planned',
  registered: 'planned',
  superseded: 'idle',
  idle: 'idle',
}
export const toneOf = (status: string): Tone => TONE_OF[status] ?? 'idle'

const STATUS_WORDS: Record<string, string> = {
  filed: 'filed and checked',
  done_unchecked: 'done, checks did not pass',
  running: 'running now',
  waiting: 'waiting',
  waiting_on_you: 'waiting on you',
  fault: 'fault',
  left_open: 'left open',
  not_made: 'not made',
  idle: 'idle',
  registered: 'planned',
  held: 'held',
  done: 'done',
  failed: 'failed',
  superseded: 'replaced',
}
export const statusWords = (status: string): string => STATUS_WORDS[status] ?? (status ? status.replace(/_/g, ' ') : 'not recorded')

/** A workflow's name made readable: `product-scope` is "Product scope". A name with spaces is kept. */
export function readableName(name: string): string {
  const t = name.includes(' ') ? name : name.replace(/[-_]+/g, ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : name
}

export const workflowNodeId = (wid: string): string => `wf:${wid}`
export const teamNodeId = (persona: string): string => `team:${persona}`

const ROLE_ORDER = ['person:requester', 'fn:identity', 'fn:adaptation', 'fn:priority', 'fn:coordination', 'fn:audit']

function artifactNode(n: MapNode): SysNode {
  const facts: Array<[string, string]> = [['Type', n.tag || 'Artifact']]
  facts.push(['Version', n.version === null ? 'not recorded' : String(n.version)])
  if (n.file) facts.push(['File', n.file])
  if (n.workflows.length) facts.push(['Made by', n.workflows.join(', ')])
  return { id: n.id, kind: 'artifact', role: n.tag || 'Artifact', label: n.label, status: n.status, tone: toneOf(n.status), statusText: statusWords(n.status), detail: n.detail, facts }
}

function workflowNode(w: MapWorkflow): SysNode {
  const facts: Array<[string, string]> = [['Id', w.id], ['Name', w.name]]
  facts.push(['Checks', w.checks.run ? `${w.checks.passed} of ${w.checks.run} passed` : 'none run'])
  if (w.atoms) facts.push(['Work atoms', statusWords(w.atoms)])
  return {
    id: workflowNodeId(w.id),
    kind: 'workflow',
    role: w.id,
    label: readableName(w.name),
    status: w.status,
    tone: toneOf(w.status),
    statusText: statusWords(w.status),
    detail: w.box ? '' : 'Made no artifact the run recorded on the map.',
    facts,
  }
}

function agentNode(n: MapNode): SysNode {
  const facts: Array<[string, string]> = []
  if (n.kind === 'function') facts.push(['AI calls', n.calls === null ? 'not recorded' : String(n.calls)])
  if (n.waitOn) facts.push(['Waiting on', n.waitOn])
  return {
    id: n.id,
    kind: 'agent',
    role: n.kind === 'person' ? 'Requester' : 'Engine agent',
    label: n.label,
    status: n.status,
    tone: toneOf(n.status),
    statusText: statusWords(n.status),
    detail: n.detail,
    facts,
  }
}

/** The worst tone of a team's workflows: what the team is doing now. */
function teamTone(tones: Tone[]): Tone {
  for (const t of ['fault', 'running', 'waiting', 'warn'] as Tone[]) if (tones.includes(t)) return t
  if (tones.length && tones.every((t) => t === 'done')) return 'done'
  return tones.length && tones.every((t) => t === 'planned') ? 'planned' : 'idle'
}

/** The system map of one run's map/1. */
export function buildSystemMap(map: RunMap): SystemMap {
  const nodes: SysNode[] = []
  const edges: SysEdge[] = []
  const have = new Set<string>()
  const seen = new Set<string>()
  const add = (n: SysNode): void => {
    if (have.has(n.id)) return
    have.add(n.id)
    nodes.push(n)
  }
  const link = (from: string, to: string, kind: SysEdgeKind, label: string, source: string): void => {
    if (from === to || !have.has(from) || !have.has(to)) return
    const id = `${kind}:${from}>${to}`
    if (seen.has(id)) return
    seen.add(id)
    edges.push({ id, from, to, kind, label, source })
  }

  const agents = map.nodes.filter((n) => n.kind === 'person' || n.kind === 'function')
  const rank = (id: string): number => (ROLE_ORDER.includes(id) ? ROLE_ORDER.indexOf(id) : ROLE_ORDER.length)
  agents.sort((a, b) => rank(a.id) - rank(b.id))
  for (const n of agents) add(agentNode(n))
  for (const n of map.nodes) if (n.kind === 'work') add(artifactNode(n))
  const wfs = new Map(map.workflows.map((w) => [w.id, w]))
  for (const w of map.workflows) add(workflowNode(w))

  // teams: one per persona, running the workflows of every step it made
  const steps = new Map(map.nodes.filter((n) => n.kind === 'engine').map((s) => [s.id, s]))
  const teams = new Map<string, string[]>()
  for (const s of steps.values()) {
    if (!s.persona) continue
    const mine = teams.get(s.persona) ?? []
    for (const w of s.workflows) if (!mine.includes(w)) mine.push(w)
    teams.set(s.persona, mine)
  }
  for (const [persona, ws] of teams) {
    const tones = ws.map((w) => toneOf(wfs.get(w)?.status ?? ''))
    const tone = teamTone(tones)
    add({
      id: teamNodeId(persona),
      kind: 'agent',
      role: 'Team',
      label: persona,
      status: tone,
      tone,
      statusText: tone === 'done' ? 'done' : tone === 'planned' ? 'planned' : statusWords(tone),
      detail: `Runs ${ws.length} workflow${ws.length === 1 ? '' : 's'}: ${ws.join(', ')}.`,
      facts: [['Workflows', String(ws.length)]],
    })
    for (const w of ws) link(teamNodeId(persona), workflowNodeId(w), 'runs', `${persona} runs ${w}`, 'map step · persona')
  }

  // what each workflow made: its out, else the box it sits on
  const made = new Map<string, string[]>()
  for (const w of map.workflows) {
    const outs = [...new Set([...w.out, ...(w.box ? [w.box] : [])])].filter((a) => have.has(a))
    made.set(w.id, outs)
    for (const a of outs) link(workflowNodeId(w.id), a, 'output', `${w.id} makes it`, 'map workflows · out')
  }

  // reads recorded into a team's step: the artifact -> each reader (all the step's workflows when the record names none)
  for (const e of map.edges) {
    if (!e.from.startsWith('work:') || !e.to.startsWith('step:')) continue
    const step = steps.get(e.to)
    const readers = e.readers.length ? e.readers : (step?.workflows ?? [])
    for (const r of readers) link(e.from, workflowNodeId(r), 'input', `read by ${r}`, e.source || `map ${e.kind}`)
  }
  // each workflow's own reads: through the artifact the read workflow made, else straight from that workflow
  for (const w of map.workflows) {
    const own = new Set(made.get(w.id) ?? [])
    for (const x of w.reads) {
      if (!wfs.has(x)) continue
      const theirs = (made.get(x) ?? []).filter((a) => !own.has(a))
      if (theirs.length) for (const a of theirs) link(a, workflowNodeId(w.id), 'input', `read by ${w.id}`, `workflows · ${w.id} · reads ${x}`)
      else if (!(made.get(x) ?? []).length) link(workflowNodeId(x), workflowNodeId(w.id), 'reads', `${w.id} reads ${x}`, `workflows · ${w.id} · reads ${x}`)
    }
  }
  // the agents' own lines
  for (const e of map.edges) {
    if (e.kind !== 'speaks_to') continue
    if (e.to.startsWith('work:')) link(e.from, e.to, 'acts', e.label || 'works on it', e.source || 'speaks_to')
    else link(e.from, e.to, 'talks', e.n === null ? 'messages' : `${e.n} message${e.n === 1 ? '' : 's'}`, 'chat · speaks_to')
  }
  return { nodes, edges, notRecorded: map.notRecorded }
}

/** The map with only the node kinds shown (the lines between hidden nodes go too). */
export function filterMap(m: SystemMap, show: ReadonlySet<SysKind>): SystemMap {
  const nodes = m.nodes.filter((n) => show.has(n.kind))
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: m.edges.filter((e) => ids.has(e.from) && ids.has(e.to)), notRecorded: m.notRecorded }
}

/** A node's neighbours, grouped by how they connect, in the words the side panel uses. */
export function connectionsOf(m: SystemMap, id: string): Array<{ title: string; ids: string[] }> {
  const groups: Array<{ title: string; dir: 'in' | 'out'; kinds: SysEdgeKind[] }> = [
    { title: 'Reads', dir: 'in', kinds: ['input', 'reads'] },
    { title: 'Makes', dir: 'out', kinds: ['output'] },
    { title: 'Made by', dir: 'in', kinds: ['output'] },
    { title: 'Read by', dir: 'out', kinds: ['input', 'reads'] },
    { title: 'Run by', dir: 'in', kinds: ['runs'] },
    { title: 'Runs', dir: 'out', kinds: ['runs'] },
    { title: 'Worked on by', dir: 'in', kinds: ['acts'] },
    { title: 'Works on', dir: 'out', kinds: ['acts'] },
    { title: 'Hears from', dir: 'in', kinds: ['talks'] },
    { title: 'Talks to', dir: 'out', kinds: ['talks'] },
  ]
  return groups
    .map((g) => ({
      title: g.title,
      ids: m.edges.filter((e) => g.kinds.includes(e.kind) && (g.dir === 'in' ? e.to === id : e.from === id)).map((e) => (g.dir === 'in' ? e.from : e.to)),
    }))
    .filter((g) => g.ids.length > 0)
}

/* ---------------------------------------------------------------- layout */

export const NODE_SIZE: Record<SysKind, { w: number; h: number }> = {
  artifact: { w: 184, h: 58 },
  workflow: { w: 184, h: 46 },
  agent: { w: 168, h: 50 },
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

function curve(a: [number, number], b: [number, number], c1: [number, number], c2: [number, number], steps = 18): Array<[number, number]> {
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

/** The layout: artifacts and workflows left to right in the order work flows (what a workflow reads is to its left, what it makes to its
 *  right), each column ordered to cross few lines; the teams in a band above, each over the workflows it runs; the Requester and the engine
 *  agents in a band above that. Deterministic: the same map always draws the same. */
export function layoutMap(m: SystemMap): MapLayout {
  const flow = m.nodes.filter((n) => n.kind !== 'agent')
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
        return ns.length ? ns.reduce((a, x) => a + (pos.get(x) ?? 0), 0) / ns.length : (pos.get(id) ?? 0)
      }
      const b = new Map(cols[i].map((id) => [id, bary(id)]))
      cols[i].sort((p, q) => (b.get(p) ?? 0) - (b.get(q) ?? 0) || p.localeCompare(q, undefined, { numeric: true }))
      index()
    }
  }
  const byId = new Map(m.nodes.map((n) => [n.id, n]))
  const placed = new Map<string, Placed>()
  const at = (n: SysNode, x: number, y: number): void => {
    placed.set(n.id, { node: n, x, y, ...NODE_SIZE[n.kind] })
  }
  cols.forEach((c, i) => c.forEach((id) => at(byId.get(id) as SysNode, i * COL, (pos.get(id) ?? 0) * ROW)))
  const flowTop = Math.min(0, ...[...placed.values()].map((p) => p.y - p.h / 2))

  // the teams: over the workflows they run
  const agents = m.nodes.filter((n) => n.kind === 'agent')
  const teams = agents.filter((n) => n.role === 'Team')
  const others = agents.filter((n) => n.role !== 'Team')
  const meanX = (id: string): number => {
    const xs = m.edges.filter((e) => e.from === id && placed.has(e.to)).map((e) => (placed.get(e.to) as Placed).x)
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
  }
  const teamY = flowTop - BAND
  const tx = teams.map((t) => ({ t, x: meanX(t.id) })).sort((a, b) => a.x - b.x || a.t.label.localeCompare(b.t.label))
  spread(tx.map((a) => a.x), NODE_SIZE.agent.w + 24).forEach((x, i) => at(tx[i].t, x, teamY))
  // the Requester and the engine agents: one row, centred over the drawing
  const xsNow = [...placed.values()].map((p) => p.x)
  const mid = xsNow.length ? (Math.min(...xsNow) + Math.max(...xsNow)) / 2 : 0
  const agentY = (teams.length ? teamY : flowTop) - BAND
  const step = NODE_SIZE.agent.w + 40
  others.forEach((n, i) => at(n, mid + (i - (others.length - 1) / 2) * step, agentY))

  const routed: Routed[] = []
  for (const e of m.edges) {
    const a = placed.get(e.from)
    const b = placed.get(e.to)
    if (!a || !b) continue
    if (a.node.kind === 'agent' && b.node.kind === 'agent') {
      // agent to agent: an arc over the row
      const s: [number, number] = [a.x, a.y - a.h / 2]
      const t: [number, number] = [b.x, b.y - b.h / 2]
      const lift = 30 + Math.abs(a.x - b.x) * 0.18 + (a.x > b.x ? 14 : 0)
      routed.push({ edge: e, points: curve(s, t, [s[0], s[1] - lift], [t[0], t[1] - lift]) })
    } else if (a.node.kind === 'agent') {
      const s: [number, number] = [a.x, a.y + a.h / 2]
      const t: [number, number] = [b.x, b.y - b.h / 2]
      const dy = Math.max(40, (t[1] - s[1]) / 2)
      routed.push({ edge: e, points: curve(s, t, [s[0], s[1] + dy], [t[0], t[1] - dy]) })
    } else {
      const s: [number, number] = [a.x + a.w / 2, a.y]
      const t: [number, number] = [b.x - b.w / 2, b.y]
      const dx = Math.max(60, Math.abs(t[0] - s[0]) / 2)
      routed.push({ edge: e, points: curve(s, t, [s[0] + dx, s[1]], [t[0] - dx, t[1]]) })
    }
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
