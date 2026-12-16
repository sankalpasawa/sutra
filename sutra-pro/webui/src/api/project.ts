/* The multi-agent project page's data layer (SUTRA_NODES_V1): the exact wire shapes of
 * GET /api/projects/{id} (snapshot), /audit and /messages, plus every control the page
 * writes. Mirrors sutra_app/orchestrator/projects.py (snapshot) and models.py
 * (ProjectOut, NodeOut, NodeApprovalCard, SystemPermissionCard). Nothing is invented:
 * every field here exists on the wire, and every endpoint is one the old project page
 * already called (project_page.js).
 *
 * Every read goes through the shared `api` client; a 404 rejects with ApiError(404) so the
 * page says the project is gone (never a sample project). */
import { api } from './client'

const enc = encodeURIComponent

/* ---------------- wire shapes (models.py) ---------------- */

/** PROJECT_STATUSES (models.py). */
export type ProjectStatusWire =
  | 'planning'
  | 'awaiting_approval'
  | 'running'
  | 'reviewing'
  | 'done'
  | 'done_with_open_items'
  | 'stopped'
  | 'failed'

/** NODE_STATES (models.py). */
export type NodeStateWire =
  | 'planned'
  | 'awaiting_approval'
  | 'awaiting_system'
  | 'ready'
  | 'queued'
  | 'leased'
  | 'running'
  | 'handing_off'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'expired'

export type NodeRoleWire = 'planner' | 'worker' | 'reviewer'

/** ProjectOut (models.py). `caps` is the frozen cap table (its `plan` lists the steps, each
 *  with the `dept` it runs in). */
export interface ProjectRow {
  id: string
  request_id?: string | null
  title?: string
  status: ProjectStatusWire
  failure_policy?: 'stop_branch' | 'stop_all'
  decide_for_me?: boolean
  paused?: boolean
  review_loops?: number
  caps?: Record<string, unknown>
  budget_credits?: number | null
  budget_usd?: number | null
  created_at?: string
  ended_at?: string | null
  stop_reason?: string
}

/** NodeOut (models.py). `calls`/`usd`/`minutes` are what the step used, every attempt counted
 *  (projects.py `_with_usage`); `usd` is null when no call was priced (Codex). */
export interface ProjectNode {
  id: string
  project_id: string
  task_id?: string | null
  role: NodeRoleWire
  runtime?: 'inline' | 'engine' | 'light'
  plan_ref?: string
  title?: string
  calls?: number | null
  usd?: number | null
  minutes?: number | null
  depends_on?: string[]
  state: NodeStateWire
  attempt?: number
  grants?: Record<string, unknown>
  scope?: string[]
  slice_credits?: number | null
  last_beat_at?: string | null
  lease_expires_at?: string | null
  failure_reason?: string
  created_at?: string
  ended_at?: string | null
}

/** snapshot() `edges`: a `depends_on` line per dependency, plus a `conflict` line per pair of
 *  steps that share files (projects.py). */
export interface ProjectEdge {
  from: string
  to: string
  kind: 'depends_on' | 'conflict'
}

/** snapshot() `spend`: every attempt of every node counted (projects.py `project_spend` /
 *  `project_cost`). `usd` is null when nothing was priced; `unpriced` counts calls with no price. */
export interface ProjectSpend {
  calls?: number | null
  usd?: number | null
  unpriced?: number
}

/** NodeApprovalCard (models.py), as `cards` in the snapshot (system cards split out). `options`
 *  are decision tokens (`allow_once` / `allow_project` / `deny`). */
export interface NodeApprovalCardWire {
  type?: string
  project_id?: string
  approval_id: string
  kind: string
  tier?: number
  node_id?: string
  question: string
  options: string[]
  expires_at?: string
  item?: string
}

/** SystemPermissionCard (models.py), as `system_cards` in the snapshot. */
export interface SystemPermissionCardWire {
  type?: string
  project_id?: string
  approval_id: string
  item: string
  label?: string
  level?: 'read' | 'write'
  steps: string[]
  platform?: string
  options?: string[]
  affects?: string[]
}

/** The question a step's own engine asked and nobody answered yet (projects.py
 *  `_step_questions`): answered by its 1-based option through the chat route. */
export interface StepQuestion {
  node_id: string
  message_id: number
  session_id?: string
  text: string
  options: string[]
}

/** One open approval row (snapshot `approvals`). */
export interface ApprovalRaw {
  id: string
  tier?: number
  node_id?: string
  status?: string
  request?: Record<string, unknown>
  expires_at?: string
}

/** GET /api/projects/{id} — projects.py `snapshot()`. */
export interface ProjectSnapshot {
  project: ProjectRow
  nodes: ProjectNode[]
  edges: ProjectEdge[]
  caps: Record<string, unknown>
  spend: ProjectSpend
  approvals: ApprovalRaw[]
  cards: NodeApprovalCardWire[]
  system_cards: SystemPermissionCardWire[]
  questions: StepQuestion[]
  request: string
  last_message_seq: number
}

/** One row of GET /api/projects/{id}/audit — nodes_store.py `audit_rows()`. */
export interface AuditRow {
  seq: number
  at: string
  project_id?: string | null
  node_id?: string | null
  role?: string
  actor?: string
  action: string
  tier?: number | null
  target?: string
  decision?: string
  reason?: string
  ref?: string
  hash?: string
}

/** One row of GET /api/projects/{id}/messages — nodes_store.py `PostedMessage.as_dict()`
 *  (`node-message/1`). `body` is parsed JSON when it was JSON, else text. */
export interface NodeMessage {
  v?: number
  project_id?: string
  seq: number
  at?: string
  from?: { node_id?: string }
  to?: { node_id?: string }
  kind?: string
  src_ref?: string
  body?: unknown
  body_sha256?: string
}

/* ---------------- reads (loopback → no token) ---------------- */

export const fetchProjectSnapshot = (id: string): Promise<ProjectSnapshot> =>
  api.get<ProjectSnapshot>(`/api/projects/${enc(id)}`)

export const fetchProjectAudit = (id: string, after = 0, limit = 200): Promise<AuditRow[]> =>
  api.get<AuditRow[]>(`/api/projects/${enc(id)}/audit?after=${after}&limit=${limit}`)

export const fetchProjectMessages = (id: string, after = 0, limit = 200): Promise<NodeMessage[]> =>
  api.get<NodeMessage[]>(`/api/projects/${enc(id)}/messages?after=${after}&limit=${limit}`)

/* ---------------- controls (writes → the X-Sutra-Token header) ----------------
 * WIRED, not called against a live server here — the unit tests invoke them with a stubbed
 * fetch (no model quota is ever spent). */

/** POST /api/projects/{id}/pause {resume}. Returns the ProjectOut. */
export const pauseProject = (id: string, resume: boolean): Promise<ProjectRow> =>
  api.post<ProjectRow>(`/api/projects/${enc(id)}/pause`, { resume })

/** POST /api/projects/{id}/continue {} — D694: a stopped project's unfinished steps go on from where their runs stopped. */
export const continueProject = (id: string): Promise<ProjectRow> =>
  api.post<ProjectRow>(`/api/projects/${enc(id)}/continue`, {})

/** POST /api/projects/{id}/stop {} — the project's agents go through the stop ladder. */
export const stopProject = (id: string): Promise<{ stopped: number }> =>
  api.post<{ stopped: number }>(`/api/projects/${enc(id)}/stop`, {})

/** POST /api/nodes/{nodeId}/stop {} — one step. */
export const stopNode = (nodeId: string): Promise<{ stopped: boolean }> =>
  api.post<{ stopped: boolean }>(`/api/nodes/${enc(nodeId)}/stop`, {})

export type ApprovalDecision = 'allow_once' | 'allow_project' | 'deny'

/** POST /api/projects/{id}/approvals/{aid} {decision} — returns the fresh snapshot. */
export const answerApproval = (
  id: string,
  approvalId: string,
  decision: ApprovalDecision,
): Promise<ProjectSnapshot> =>
  api.post<ProjectSnapshot>(`/api/projects/${enc(id)}/approvals/${enc(approvalId)}`, { decision })

/** POST /api/projects/{id}/system/{item}/check {} — the computer is asked again. */
export const systemCheck = (id: string, item: string): Promise<ProjectSnapshot> =>
  api.post<ProjectSnapshot>(`/api/projects/${enc(id)}/system/${enc(item)}/check`, {})

/** POST /api/projects/{id}/system/{item}/skip {} — cancel only the steps that need it. */
export const systemSkip = (id: string, item: string): Promise<ProjectSnapshot> =>
  api.post<ProjectSnapshot>(`/api/projects/${enc(id)}/system/${enc(item)}/skip`, {})

/** POST /api/projects/{id}/questions/{messageId}/answer {option} — the 1-based option of a
 *  step's own engine question. */
export const answerStepQuestion = (
  id: string,
  messageId: number,
  option: number,
): Promise<{ delivered: string }> =>
  api.post<{ delivered: string }>(`/api/projects/${enc(id)}/questions/${messageId}/answer`, {
    option,
  })

/* ---------------- pure selectors (ported from project_store.js) ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** The project's team/dept id: the first plan step that names one (projects.py caps.plan).
 *  Undefined while a new project is still being planned. */
export function deptOf(snapshot: Pick<ProjectSnapshot, 'caps'>): string | undefined {
  return deptsOf(snapshot)[0]
}

/** Every team the plan's steps run in, each once, in the order the plan first names them (projects.py caps.plan). Empty while a new project is
 *  still being planned. */
export function deptsOf(snapshot: Pick<ProjectSnapshot, 'caps'>): string[] {
  const caps = snapshot.caps as { plan?: Array<{ dept?: unknown }> } | undefined
  const plan = Array.isArray(caps?.plan) ? caps!.plan : []
  const found: string[] = []
  for (const step of plan) {
    const dept = isObj(step) ? step.dept : undefined
    if (typeof dept === 'string' && dept && !found.includes(dept)) found.push(dept)
  }
  return found
}

/** A step's name in the owner's words (project_store.js `nodeName`): its title, else "Step
 *  <ref>", "The reviewer" or "The planner". */
export function nodeName(node: Partial<ProjectNode> | undefined): string {
  if (!node || typeof node !== 'object') return 'A step'
  if (node.role === 'reviewer') return 'The reviewer'
  if (node.role === 'planner') return 'The planner'
  const ref = typeof node.plan_ref === 'string' ? node.plan_ref.trim() : ''
  const title =
    typeof node.title === 'string'
      ? node.title.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
      : ''
  if (title && title !== ref) return title.length > 70 ? title.slice(0, 69).trimEnd() + '…' : title
  return ref ? 'Step ' + ref : 'A step'
}

/** The depth of each node: 0 when nothing comes before it, else one more than its deepest
 *  earlier node. Both edge kinds count; a cycle cannot loop (project_store.js `depths`). */
export function depths(nodes: Array<Pick<ProjectNode, 'id'>>, edges: ProjectEdge[]): Record<string, number> {
  const ids = nodes.map((n) => n.id)
  const before: Record<string, string[]> = {}
  ids.forEach((id) => {
    before[id] = []
  })
  edges.forEach((e) => {
    if (e && before[e.to] && before[e.from]) before[e.to].push(e.from)
  })
  const out: Record<string, number> = {}
  const walking: Record<string, boolean> = {}
  const go = (id: string): number => {
    if (id in out) return out[id]
    if (walking[id]) return 0
    walking[id] = true
    out[id] = before[id].length ? 1 + Math.max(...before[id].map(go)) : 0
    walking[id] = false
    return out[id]
  }
  ids.forEach(go)
  return out
}

/** The start of the reason of an audit row the rule table answered (gatekeeper.DECIDE_FOR_ME). */
export const DECIDED_BY = 'decided_by rule:decide_for_me'

export interface DecidedRow {
  seq: number
  at: string
  node_id: string
  decision: 'yes' | 'no'
  why: string
}

/** The questions Sutra answered for the owner while Decide for me was on (project_store.js
 *  `decidedList`): which answer and the rule's own words, oldest first. */
export function decidedList(rows: AuditRow[] | undefined): DecidedRow[] {
  return (Array.isArray(rows) ? rows : [])
    .filter(
      (r) =>
        isObj(r) &&
        r.action === 'gate.decided' &&
        typeof r.reason === 'string' &&
        r.reason.startsWith(DECIDED_BY),
    )
    .map((r) => ({
      seq: r.seq,
      at: r.at,
      node_id: r.node_id || '',
      decision: r.decision === 'deny' ? ('no' as const) : ('yes' as const),
      why: String(r.reason)
        .slice(DECIDED_BY.length)
        .replace(/^[:\s]+/, '')
        .replace(/^[a-z0-9_]+:\s*/, ''),
    }))
}
