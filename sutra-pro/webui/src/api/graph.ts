/** Agent Org — the live workflow graph and the live org chart, mapped to the
 *  `GraphData` the Three.js views consume, plus the richer per-node facts the
 *  List view and the inline node card read.
 *
 *  Backend (read-only, no token):
 *   - GET /api/graph   sutra_app/orchestrator/api/graph.py:41  -> GraphView
 *     GraphView        sutra_app/orchestrator/models.py:156    {version, chart_version, nodes: GraphNodeOut[], edges: GraphEdgeOut[]}
 *     GraphNodeOut     sutra_app/orchestrator/models.py:137    {id, kind, label, status, detail, chat_session_id, org_node_id, dept_id, task_id, fn, step_ref, version, meta}
 *     GraphEdgeOut     sutra_app/orchestrator/models.py:130    {src, dst, kind, label}
 *     NodeState        sutra_app/library/node.py:71            idle|running|waiting|waiting_on_you|fault|filed|done_unchecked|left_open|not_made
 *   - GET /api/chart   sutra_app/orchestrator/api/chart.py:62  -> ChartView
 *     ChartView        sutra_app/orchestrator/models.py:93     {version, nodes: ChartNodeOut[]}
 *     ChartNodeOut     sutra_app/orchestrator/models.py:84     {id, kind(root|department|division), name, purpose, parent_id, position}
 *   - GET /api/chart/notes  sutra_app/orchestrator/api/insight.py:57 -> ChartNotesOut
 *     ChartNotesOut    sutra_app/orchestrator/chart_health.py:74 {notes: ChartNote[], total}
 *     ChartNote        sutra_app/orchestrator/chart_health.py:67 {kind(overlap|no_purpose|quiet), nodes, words, say}
 *
 *  Live reads these and shows the honest empty/error state on failure — never a
 *  sample org. The mocks below exist only for vite dev / tests (!LIVE). */
import { api } from './client'
import type { GraphData } from './types'

/* ---------------- /api/graph (the workflow graph) ---------------- */

export type GraphNodeKind = 'root' | 'department' | 'division' | 'function' | 'step'
export type NodeState =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'waiting_on_you'
  | 'fault'
  | 'filed'
  | 'done_unchecked'
  | 'left_open'
  | 'not_made'

export interface GraphNodeOut {
  id: string
  kind: GraphNodeKind
  label: string
  status: NodeState
  detail?: string
  fn?: string | null
  dept_id?: string | null
  task_id?: string | null
}
export interface GraphEdgeOut {
  src: string
  dst: string
  kind?: string
  label?: string
}
export interface GraphViewOut {
  version?: number
  chart_version?: number
  nodes?: GraphNodeOut[]
  edges?: GraphEdgeOut[]
}

/* ---------------- /api/chart (the org chart) ---------------- */

export interface ChartNodeOut {
  id: string
  kind?: string
  name?: string
  purpose?: string
  parent_id?: string | null
  position?: number
}
export interface ChartViewOut {
  version?: number
  nodes?: ChartNodeOut[]
}

/* ---------------- /api/chart/notes (drift) ---------------- */

export type ChartNoteKind = 'overlap' | 'no_purpose' | 'quiet'
export interface ChartNoteOut {
  kind?: ChartNoteKind
  words?: string
  say?: string
}
export interface ChartNotesOut {
  notes?: ChartNoteOut[]
  total?: number
}

/* ---------------- the UI view ---------------- */

/** A graph node with the facts the 3D `GraphNode` (id/label/color) cannot carry —
 *  what the List view and the inline node card show. */
export interface OrgNodeInfo {
  id: string
  label: string
  kind: string
  /** workflow nodes only: the live NodeState */
  state?: NodeState
  detail?: string
  color: string
}

/** One view: the `GraphData` for the Three.js components + a per-id fact lookup. */
export interface OrgView {
  data: GraphData
  info: Record<string, OrgNodeInfo>
}

export const EMPTY_VIEW: OrgView = { data: { nodes: [], edges: [] }, info: {} }

/* ---------------- colours (literal hex — a WebGL material cannot read a CSS var) ---------------- */

/** A node's live state → a status hue, so the workflow graph reads at a glance. */
const STATE_COLOR: Record<NodeState, string> = {
  running: '#3e8e5e',
  waiting: '#d9822b',
  waiting_on_you: '#d9822b',
  fault: '#b3412e',
  left_open: '#b3412e',
  done_unchecked: '#3d5a80',
  filed: '#3d5a80',
  idle: '#8a8d86',
  not_made: '#8a8d86',
}
const KIND_SIZE: Record<string, number> = { root: 1.6, department: 1.2, division: 1.0, function: 1.0, step: 0.8 }

/** The org chart has no state: colour each unit by what it is (matches live.ts). */
const CHART_COLOR: Record<string, string> = { root: '#9a4a2f', department: '#3d5a80', division: '#2c6b45' }
const CHART_SIZE: Record<string, number> = { root: 1.6, department: 1.2, division: 0.95 }

/* ---------------- pure mappers ---------------- */

/** Pure: a GraphView → the workflow view. Nodes coloured by live state, sized by
 *  kind; only edges whose both ends are present are kept. */
export function mapWorkflowGraph(view: GraphViewOut): OrgView {
  const nodes = Array.isArray(view.nodes) ? view.nodes : []
  const ids = new Set(nodes.map((n) => n.id))
  const info: Record<string, OrgNodeInfo> = {}
  const gnodes = nodes.map((n) => {
    const color = STATE_COLOR[n.status] ?? '#8a8d86'
    const label = n.label?.trim() || n.id
    info[n.id] = { id: n.id, label, kind: n.kind, state: n.status, detail: n.detail?.trim() || undefined, color }
    return { id: n.id, label, color, size: KIND_SIZE[n.kind] ?? 0.85, group: n.dept_id ?? n.kind }
  })
  const edges = (Array.isArray(view.edges) ? view.edges : [])
    .filter((e) => ids.has(e.src) && ids.has(e.dst))
    .map((e) => ({ source: e.src, target: e.dst, kind: 'relation' as const }))
  return { data: { nodes: gnodes, edges }, info }
}

/** Pure: the org chart's nodes → the org-chart view. Every unit a node, every
 *  parent link an edge (re-implements live.ts mapOrgChart, carrying `purpose`). */
export function mapOrgChartView(nodes: ChartNodeOut[]): OrgView {
  const ids = new Set(nodes.map((n) => n.id))
  const info: Record<string, OrgNodeInfo> = {}
  const gnodes = nodes.map((n) => {
    const kind = n.kind ?? 'node'
    const color = CHART_COLOR[kind] ?? '#8a8d86'
    const label = n.name?.trim() || n.id
    info[n.id] = { id: n.id, label, kind, detail: n.purpose?.trim() || undefined, color }
    return { id: n.id, label, color, size: CHART_SIZE[kind] ?? 0.85, group: kind }
  })
  const edges = nodes
    .filter((n) => n.parent_id && ids.has(n.parent_id))
    .map((n) => ({ source: String(n.parent_id), target: n.id, kind: 'relation' as const }))
  return { data: { nodes: gnodes, edges }, info }
}

const NOTE_ORDER: ChartNoteKind[] = ['overlap', 'no_purpose', 'quiet']
const NOTE_PHRASE: Record<ChartNoteKind, (n: number) => string> = {
  overlap: (n) => `${n} overlapping team${n === 1 ? '' : 's'}`,
  no_purpose: (n) => `${n} team${n === 1 ? '' : 's'} with no purpose`,
  quiet: (n) => `${n} team${n === 1 ? '' : 's'} nobody uses`,
}

/** Pure: the drift notes → one change-log line, or '' when nothing has drifted. */
export function mapChartNotes(out: ChartNotesOut): string {
  const notes = Array.isArray(out.notes) ? out.notes : []
  if (notes.length === 0) return ''
  const counts = new Map<ChartNoteKind, number>()
  for (const note of notes) {
    if (note.kind && note.kind in NOTE_PHRASE) counts.set(note.kind, (counts.get(note.kind) ?? 0) + 1)
  }
  const parts = NOTE_ORDER.filter((k) => counts.has(k)).map((k) => NOTE_PHRASE[k](counts.get(k) as number))
  if (parts.length === 0) return ''
  const total = typeof out.total === 'number' && out.total > 0 ? out.total : notes.length
  const extra = total > notes.length ? ` (+${total - notes.length} more)` : ''
  return parts.join(' · ') + extra
}

/* ---------------- fetchers (reads → no token) ---------------- */

/** GET /api/graph — the live workflow graph. */
export async function fetchWorkflowGraph(): Promise<OrgView> {
  const view = await api.get<GraphViewOut>('/api/graph')
  return mapWorkflowGraph(view ?? {})
}

/** GET /api/chart — the live org chart. */
export async function fetchOrgChartGraph(): Promise<OrgView> {
  const chart = await api.get<ChartViewOut>('/api/chart')
  return mapOrgChartView(Array.isArray(chart?.nodes) ? chart.nodes : [])
}

/** GET /api/chart/notes — the one-line drift summary (best-effort; '' when clean). */
export async function fetchChartNotes(): Promise<string> {
  const out = await api.get<ChartNotesOut>('/api/chart/notes')
  return mapChartNotes(out ?? {})
}

/* ---------------- mocks (vite dev / tests only — LIVE never uses these) ---------------- */

/** A small workflow graph shaped like a live GraphView, so !LIVE renders the same
 *  OrgView the served app builds. */
export const MOCK_WORKFLOW: GraphViewOut = {
  version: 1,
  chart_version: 1,
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle' },
    { id: 'growth', kind: 'department', label: 'Growth', status: 'running', dept_id: 'growth' },
    { id: 'growth.identity', kind: 'function', label: 'Identity', status: 'done_unchecked', fn: 'identity', dept_id: 'growth' },
    { id: 'growth.priority', kind: 'function', label: 'Priority', status: 'running', fn: 'priority', dept_id: 'growth' },
    { id: 'growth.audit', kind: 'function', label: 'Audit', status: 'waiting_on_you', fn: 'audit', dept_id: 'growth' },
    { id: 'growth-step-a', kind: 'step', label: 'Draft the landing copy', status: 'running', dept_id: 'growth', detail: 'First pass at the hero section.' },
  ],
  edges: [
    { src: 'root', dst: 'growth', kind: 'contains' },
    { src: 'growth', dst: 'growth.identity', kind: 'has_function' },
    { src: 'growth', dst: 'growth.priority', kind: 'has_function' },
    { src: 'growth', dst: 'growth.audit', kind: 'has_function' },
    { src: 'growth.priority', dst: 'growth-step-a', kind: 'has_step' },
  ],
}

/** A small org chart (root → departments → divisions). */
export const MOCK_CHART: ChartNodeOut[] = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'growth', kind: 'department', name: 'Growth', parent_id: 'root', position: 0, purpose: 'Bring Sutra Pro to the people who need it' },
  { id: 'brand', kind: 'division', name: 'Brand', parent_id: 'growth', position: 0 },
  { id: 'ops', kind: 'department', name: 'Operations', parent_id: 'root', position: 1, purpose: 'Keep the lights on' },
]
