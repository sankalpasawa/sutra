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
import type { GraphViewWire, WireEdge, WireNode } from '../three/graphLayout'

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
  /** The node's own chat session (models.py:137). The unseen-message dot hangs off it. */
  chat_session_id?: string | null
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
/** NoteNode — chart_health.py:59: `label` is the exact text of the node's name inside `words`, so
 *  a panel can turn that very run of text into a button that opens the node's card. */
export interface NoteNodeOut {
  id?: string
  label?: string
}
export interface ChartNoteOut {
  kind?: ChartNoteKind
  nodes?: NoteNodeOut[]
  words?: string
  say?: string
}
export interface ChartNotesOut {
  notes?: ChartNoteOut[]
  total?: number
}

/* ---------------- /api/chart/changes (the change log) ---------------- */

export type ChangeDecision = 'reuse' | 'add' | 'rearrange'
export type ChangeStatus = 'applied' | 'pending_approval' | 'rejected' | 'stale' | 'failed'
/** ChartChangeOut — models.py:98. The change log's rows; `added`/`moved`/`archived`/`reused` are the
 *  org-node ids a change touched (only when `status === 'applied'` do they mark the chart). */
export interface ChartChangeOut {
  seq?: number
  id?: string
  at?: string
  actor?: 'chat_agent' | 'user' | 'system'
  decision?: ChangeDecision
  status?: ChangeStatus
  summary?: string
  reason?: string
  task_id?: string
  task_title?: string
  revision?: number | null
  added?: string[]
  moved?: string[]
  archived?: string[]
  reused?: string[]
}

/* ---------------- /api/find (team + chat search) ---------------- */

export type FindField = 'name' | 'purpose' | 'task' | 'outcome'
/** FoundOut — team_find.py:41. One team or division that matched, with the reason and a snippet. */
export interface FoundOut {
  team_id?: string
  team_name?: string
  node_id?: string
  kind?: 'department' | 'division'
  address?: string
  matched_on?: FindField[]
  snippet?: string
}
/** One chat-search hit (ChatSearch), shown as a second group under the teams. */
export interface FindMessageOut {
  session_id?: string
  message_id?: number
  title?: string
  snippet?: string
  at?: string
  archived?: boolean
}
/** GET /api/find — insight.py:63 adds `messages` to TeamFindOut (team_find.py:51). */
export interface FindOut {
  teams?: FoundOut[]
  counts?: Record<string, number>
  truncated?: boolean
  messages?: FindMessageOut[]
}

/** The chat-session ids the app can open (team_find.js:29 SESSION). A hit whose id is not one of
 *  these is shown as plain text and routes nowhere — an id is never put into a link unchecked. */
export const CHAT_SESSION = /^(cs_[0-9a-f]{12}|cs_org|cs_old_[a-z0-9]{12})$/

/** One chat hit as the find panel renders it: the words, and the route that opens that chat
 *  (`/chat/{sid}`, the app's own ChatPage route) or null when the id is not an openable session. */
export interface FindChatRow {
  sessionId: string
  label: string
  snippet: string
  older: boolean
  route: string | null
}

const oneLine = (v: unknown): string => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Pure: GET /api/find's `messages` → the rows under "Found in chats" (ports team_find.messageRow).
 *  An archived session reads "older chat"; the row's route opens the real chat. */
export function findChatRows(out: FindOut | null | undefined): FindChatRow[] {
  const rows = Array.isArray(out?.messages) ? (out as FindOut).messages ?? [] : []
  return rows
    .filter((r): r is FindMessageOut => r !== null && typeof r === 'object')
    .map((r) => {
      const sessionId = oneLine(r.session_id)
      const openable = CHAT_SESSION.test(sessionId)
      return {
        sessionId,
        label: oneLine(r.title) || sessionId,
        snippet: oneLine(r.snippet),
        older: r.archived === true,
        route: openable ? `/chat/${sessionId}` : null,
      }
    })
    .filter((r) => r.sessionId !== '')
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

/** GET /api/chart/notes — the full structured notes, for the drift-notes panel (node buttons + 'Say to…'). */
export async function fetchChartNotesFull(): Promise<ChartNotesOut> {
  const out = await api.get<ChartNotesOut>('/api/chart/notes')
  return out ?? {}
}

/** GET /api/chart/changes?limit=&newest=true — the newest `limit` changes (oldest-first on the wire;
 *  the change log renders them newest-first). insight/chart.py:67. */
export async function fetchChartChanges(limit = 50): Promise<ChartChangeOut[]> {
  const rows = await api.get<ChartChangeOut[]>(`/api/chart/changes?limit=${limit}&newest=true`)
  return Array.isArray(rows) ? rows : []
}

/** GET /api/find?q= — teams/divisions and chat messages that match (insight.py:63). A query under two
 *  characters never reaches the server (returns the empty answer). */
export async function fetchFind(q: string): Promise<FindOut> {
  const words = q.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!words.split(' ').some((w) => w.length >= 2)) return { teams: [], counts: {}, messages: [] }
  const out = await api.get<FindOut>(`/api/find?q=${encodeURIComponent(words)}`)
  return out ?? { teams: [], counts: {}, messages: [] }
}

/* ---------------- chart marks + the change log (pure; ports chart_marks.js) ---------------- */

/** The changes that have a seq, newest first (equal seqs keep their order). */
export function newestFirst(changes: ChartChangeOut[]): ChartChangeOut[] {
  return (Array.isArray(changes) ? changes : []).filter((c) => c && typeof c.seq === 'number').slice().sort((a, b) => (b.seq as number) - (a.seq as number))
}

/** The selected change: the one with seq `wanted`, else the newest when none is asked for. */
export function selectedChange(sorted: ChartChangeOut[], wanted?: number | null): ChartChangeOut | undefined {
  if (wanted === undefined || wanted === null) return sorted[0]
  return sorted.find((c) => c.seq === wanted)
}

export type MarkKind = 'add' | 'move' | 'reuse'
export interface NodeMark {
  mark: MarkKind
  tag: string
}
const BY_WORDS: Record<MarkKind, string> = { add: 'added by ', move: 'moved by ', reuse: 'reused by ' }

/** marksOf(changes, seq) -> {orgNodeId: {mark, tag}} for the selected change (only when applied). */
export function marksOf(changes: ChartChangeOut[], seq?: number | null): Record<string, NodeMark> {
  const change = selectedChange(newestFirst(changes), seq)
  if (change === undefined || change.status !== 'applied') return {}
  const title = (change.task_title ?? '').trim()
  const where = title !== '' ? 'task: ' + title : 'change ' + change.seq
  const out: Record<string, NodeMark> = {}
  const seen = new Set<string>()
  ;([
    ['added', 'add'],
    ['moved', 'move'],
    ['reused', 'reuse'],
  ] as Array<[keyof ChartChangeOut, MarkKind]>).forEach(([key, mark]) => {
    const ids = change[key]
    ;(Array.isArray(ids) ? (ids as string[]) : []).forEach((id) => {
      if (typeof id !== 'string' || id === '' || seen.has(id)) return
      seen.add(id)
      out[id] = { mark, tag: BY_WORDS[mark] + where }
    })
  })
  return out
}

export interface ChangeLogRow {
  seq: number
  decision: ChangeDecision | ''
  status: ChangeStatus | ''
  summary: string
  reason: string
  at: string
  clock: string
  taskTitle: string
  statusNote: string
}
const statusNote = (status?: string): string =>
  status === 'applied' ? '' : status === 'pending_approval' ? 'waiting for your yes or no' : 'not applied'
const two = (n: number): string => (n < 10 ? '0' : '') + n
function clockOf(at?: string): string {
  const when = new Date(typeof at === 'string' ? at : NaN)
  if (Number.isNaN(when.getTime())) return ''
  return two(when.getHours()) + ':' + two(when.getMinutes())
}
/** The change-log rows, newest first — the data the ChangeLog panel renders. */
export function changeLogRows(changes: ChartChangeOut[]): ChangeLogRow[] {
  return newestFirst(changes).map((c) => ({
    seq: c.seq as number,
    decision: (c.decision ?? '') as ChangeDecision | '',
    status: (c.status ?? '') as ChangeStatus | '',
    summary: (c.summary ?? '').trim(),
    reason: (c.reason ?? '').trim(),
    at: c.at ?? '',
    clock: clockOf(c.at),
    taskTitle: (c.task_title ?? '').trim(),
    statusNote: statusNote(c.status),
  }))
}

/* ---------------- the chart as an engine wire (ports chart_marks.toGraph) ---------------- */

/** A ChartView's nodes → a GraphViewWire the SVG engine (graphLayout.validate/layout) consumes:
 *  every unit a node (idle, purpose as detail), every parent link a `contains` edge, in position order. */
export function chartToWire(nodes: ChartNodeOut[]): GraphViewWire {
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n === 'object')
  const place = (n: ChartNodeOut): number => (typeof n.position === 'number' && Number.isFinite(n.position) ? n.position : 0)
  const sorted = list.map((n, i) => [n, i] as const).sort((a, b) => place(a[0]) - place(b[0]) || a[1] - b[1]).map((p) => p[0])
  const ids = new Set(sorted.map((n) => n.id))
  const wireNodes: WireNode[] = sorted.map((n) => ({
    id: n.id,
    kind: n.kind ?? 'department',
    label: n.name ?? n.id,
    status: 'idle',
    detail: n.purpose ?? '',
    org_node_id: n.id,
    dept_id: n.kind === 'department' ? n.id : null,
  }))
  const edges: WireEdge[] = sorted
    .filter((n) => n.parent_id && n.parent_id !== n.id && ids.has(n.parent_id))
    .map((n) => ({ src: String(n.parent_id), dst: n.id, kind: 'contains' }))
  return { nodes: wireNodes, edges }
}

/* ---------------- find: which boxes stay lit in the chart (ports team_find.dimming) ---------------- */

const FIND_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/
/** The matched node ids, and the ancestors above them, from the find rows + the chart's parent links. */
export function findLit(rows: FoundOut[], parentOf: Map<string, string | null>): { hits: string[]; ancestors: string[] } {
  const ids = Array.from(new Set((Array.isArray(rows) ? rows : []).map((r) => (r.node_id ?? '').trim()).filter((id) => FIND_ID.test(id))))
  const found = ids.filter((id) => parentOf.has(id))
  const lit = new Set(found)
  const above: string[] = []
  found.forEach((id) => {
    const seen = new Set([id])
    let up = parentOf.get(id) ?? null
    while (up && !seen.has(up) && parentOf.has(up)) {
      seen.add(up)
      if (!lit.has(up) && !above.includes(up)) above.push(up)
      up = parentOf.get(up) ?? null
    }
  })
  return { hits: found, ancestors: above.filter((id) => FIND_ID.test(id)) }
}

/* ---------------- mocks (vite dev / tests only — LIVE never uses these) ---------------- */

/** A small workflow graph shaped like a live GraphView, so !LIVE renders the same
 *  OrgView the served app builds. */
export const MOCK_WORKFLOW: GraphViewOut = {
  version: 1,
  chart_version: 1,
  nodes: [
    { id: 'root', kind: 'root', label: 'Sutra Pro', status: 'idle', chat_session_id: 'cs_org' },
    { id: 'growth', kind: 'department', label: 'Growth', status: 'running', dept_id: 'growth', chat_session_id: 'cs_0000000000aa' },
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

/** A small change log (newest last on the wire; the panel sorts newest-first). */
export const MOCK_CHANGES: ChartChangeOut[] = [
  {
    seq: 1,
    id: 'chg-0001',
    at: '2026-12-03T08:30:00Z',
    actor: 'chat_agent',
    decision: 'add',
    status: 'applied',
    summary: 'Added the Growth team',
    reason: 'The landing-page project needed a team to own reach.',
    task_id: 'tsk_0000',
    task_title: 'Coffee shop landing page',
    added: ['growth'],
  },
  {
    seq: 2,
    id: 'chg-0002',
    at: '2026-12-03T09:15:00Z',
    actor: 'chat_agent',
    decision: 'add',
    status: 'applied',
    summary: 'Added a Brand division under Growth',
    reason: 'Brand voice needed its own space.',
    task_id: 'tsk_0001',
    task_title: 'Coffee shop landing page',
    added: ['brand'],
  },
]

/** A small find answer for vite dev / tests. */
export const MOCK_FIND: FindOut = {
  teams: [{ team_id: 'growth', team_name: 'Growth', node_id: 'growth', kind: 'department', address: 'Growth', matched_on: ['name'], snippet: '' }],
  counts: { department: 1, division: 0 },
  truncated: false,
  messages: [{ session_id: 'cs_0000000000aa', message_id: 4, title: 'Growth chat', snippet: 'the landing copy', at: '2026-12-03T09:00:00Z', archived: false }],
}

/** Re-exported so screens that build the SVG engine input have one import site. */
export type { GraphViewWire }
