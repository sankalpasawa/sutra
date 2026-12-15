/* The system map of a run (D682): the run's map/1 (GET /api/map) read as Artifact -> Workflow -> Artifact, with the agents that run the
 * workflows and act on the artifacts. Code only, no guessing: every node and every line comes from a record the engine's map carries, and a
 * relationship the run did not record is not drawn. Pure functions, so the screen and the tests share them.
 *
 *   artifact  a map node of kind `work` (the Charter, a document, a spec, the site, a send)
 *   workflow  an entry of the map's `workflows` (W-n): what it reads, what it made, the artifact it sits on
 *   agent     the Requester (`person`) and each team persona that ran a step (`engine.persona`): who executes the work
 *   function  the five system functions of the engine (Identity, Adaptation, Priority, Coordination, Audit): Sutra's own core
 *
 *   input   artifact -> workflow    a read recorded into a team's step (`readers`), or a workflow's `reads` of a workflow that made an artifact
 *   output  workflow -> artifact    the workflow's `out`, else the artifact it sits on (`box`)
 *   reads   workflow -> workflow    a recorded read of a workflow that made no artifact on the map
 *   runs    agent -> workflow       the team persona of a step and the step's workflows
 *   acts    function -> artifact    a `speaks_to` line from a function to an artifact (wrote the charter, calls, audits)
 *   talks   agent/function <-> ...  a `speaks_to` line between the Requester and the functions (message counts)
 */
import type { MapNode, MapWorkflow, RunMap } from '../../../api/runMap'

export type SysKind = 'artifact' | 'workflow' | 'agent' | 'function'
export type SysEdgeKind = 'input' | 'output' | 'reads' | 'runs' | 'acts' | 'talks'
/** The status as the map paints it. */
export type Tone = 'done' | 'running' | 'waiting' | 'warn' | 'fault' | 'planned' | 'idle'

export interface SysNode {
  id: string
  kind: SysKind
  /** artifact: its tag (Charter, PRD, Spec, Site, Send); workflow: its W-n; agent: Requester or Team; function: System function. */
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

export const KIND_LABEL: Record<SysKind, string> = { artifact: 'Artifact', workflow: 'Workflow', agent: 'Agent', function: 'System function' }
export const EDGE_LABEL: Record<SysEdgeKind, string> = {
  input: 'artifact read by a workflow',
  output: 'workflow makes an artifact',
  reads: 'workflow reads a workflow (no artifact recorded)',
  runs: 'agent runs a workflow',
  acts: 'system function works on an artifact',
  talks: 'messages between you and the functions',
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
    kind: n.kind === 'person' ? 'agent' : 'function',
    role: n.kind === 'person' ? 'Requester' : 'System function',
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


/** A node and everything one line away from it, with the lines among them: the Focus view. An unknown id gives the map unchanged. */
export function neighbourhood(m: SystemMap, id: string): SystemMap {
  if (!m.nodes.some((n) => n.id === id)) return m
  const keep = new Set([id])
  for (const e of m.edges) {
    if (e.from === id) keep.add(e.to)
    if (e.to === id) keep.add(e.from)
  }
  const nodes = m.nodes.filter((n) => keep.has(n.id))
  return { nodes, edges: m.edges.filter((e) => keep.has(e.from) && keep.has(e.to)), notRecorded: m.notRecorded }
}
