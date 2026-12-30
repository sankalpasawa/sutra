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

/** ProjectOut (models.py). `caps` is the frozen cap table; the plan in it stays on the server. */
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
  /** How many teams its plan gives work to. */
  teams?: number
  budget_credits?: number | null
  budget_usd?: number | null
  created_at?: string
  ended_at?: string | null
  stop_reason?: string
}

/** The dollars that you gave the project yourself. Without them the server writes down what was left of your month when it began: that is no budget of yours. */
export const ownBudget = (p: ProjectRow): number | null => (p.caps?.usd_from_month ? null : (p.budget_usd ?? null))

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
  /** The team that the step runs in, and that team's run of it. Null for a step without a task, and `run_id` until it has begun. */
  dept_id?: string | null
  run_id?: string | null
  calls?: number | null
  usd?: number | null
  /** Its calls that came without a price. */
  unpriced?: number
  /** How long it was at work, without its waits. */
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
  /** Who asked its run to stop: owner, app or system; '' when nobody did. */
  stopped_by?: string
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
  /** How long the project was at work: the times of its steps, an hour in which two of them worked counted once. Null before the first one began. */
  minutes?: number | null
  approvals: ApprovalRaw[]
  cards: NodeApprovalCardWire[]
  system_cards: SystemPermissionCardWire[]
  questions: StepQuestion[]
  request: string
  /** The files that came with the request. `kept`: the app still has it. */
  request_files?: Array<{ id: string; name: string; kept: boolean }>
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

export interface StartRequest {
  /** The same id twice starts one project. */
  client_id: string
  text: string
  usd_budget?: number
  failure_policy?: 'stop_branch' | 'stop_all'
  decide_for_me?: boolean
  /** Files that the app has already, to go with the request. */
  files?: Array<{ id: string; name: string }>
  /** The one team that it is planned in; without it the company decides which teams are needed. */
  team_id?: string
}
/** POST /api/projects: a request in your own words, planned by the company as a new project. The answer comes before the plan. */
export const startProject = (request: StartRequest): Promise<unknown> => api.post('/api/projects', request)

/** POST /api/projects/{id}/decide {on}: Decide for me for every team of the project, those at work and those that start later. Resolves to what it is now. */
export const decideForProject = async (id: string, on: boolean): Promise<boolean> =>
  (await api.post<ProjectRow>(`/api/projects/${enc(id)}/decide`, { on })).decide_for_me === true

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

/** POST /api/projects/{id}/system/{item}/check {} — the computer is asked again. While it still says no the question stays, and this throws. */
export async function systemCheck(id: string, item: string): Promise<ProjectSnapshot> {
  const after = await api.post<ProjectSnapshot>(`/api/projects/${enc(id)}/system/${enc(item)}/check`, {})
  if ((after?.system_cards ?? []).some((c) => c.item === item)) throw new Error('This computer does not allow it yet. Follow the steps, then check again.')
  return after
}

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

/** Every team that the steps of a project run in, each once, in the order of the plan. Empty while the project is still being planned. */
export function deptsOf(nodes: ReadonlyArray<Pick<ProjectNode, 'dept_id'>>): string[] {
  return [...new Set(nodes.flatMap((n) => (n.dept_id ? [n.dept_id] : [])))]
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

/** The start of the reason of an audit row the rule table answered (gatekeeper.DECIDE_FOR_ME). */
export const DECIDED_BY = 'decided_by rule:decide_for_me'

export interface DecidedRow {
  seq: number
  at: string
  node_id: string
  decision: 'yes' | 'no'
  /** The row of the server's table that answered (gatekeeper.RULE_TABLE), and what it says there. */
  rule: string
  why: string
}

/** The questions Sutra answered for the owner while Decide for me was on (project_store.js
 *  `decidedList`): which answer, by which rule, oldest first. */
export function decidedList(rows: AuditRow[] | undefined): DecidedRow[] {
  return (Array.isArray(rows) ? rows : [])
    .filter(
      (r) =>
        isObj(r) &&
        r.action === 'gate.decided' &&
        typeof r.reason === 'string' &&
        r.reason.startsWith(DECIDED_BY),
    )
    .map((r) => {
      const said = String(r.reason).slice(DECIDED_BY.length).replace(/^[:\s]+/, '')
      const rule = /^([a-z0-9_]+):\s*/.exec(said)
      return { seq: r.seq, at: r.at, node_id: r.node_id || '', decision: r.decision === 'deny' ? ('no' as const) : ('yes' as const), rule: rule?.[1] ?? '', why: said.slice(rule?.[0].length ?? 0) }
    })
}
