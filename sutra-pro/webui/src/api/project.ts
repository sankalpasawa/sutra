/* The multi-agent project page's data layer (SUTRA_NODES_V1): the exact wire shapes of
 * GET /api/projects/{id} (snapshot), /audit and /messages, plus every control the page
 * writes. Mirrors sutra_app/orchestrator/projects.py (snapshot) and models.py
 * (ProjectOut, NodeOut, NodeApprovalCard, SystemPermissionCard). Nothing is invented:
 * every field here exists on the wire, and every endpoint is one the old project page
 * already called (project_page.js).
 *
 * LIVE reads the real endpoints through the shared `api` client; a 404 rejects with
 * ApiError(404) so the page says the project is gone (never a sample). The mock below is
 * returned only behind !LIVE (vite dev / tests), synchronously, in the same shape. */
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
  const caps = snapshot.caps as { plan?: Array<{ dept?: unknown }> } | undefined
  const plan = Array.isArray(caps?.plan) ? caps!.plan : []
  for (const step of plan) {
    const dept = isObj(step) ? step.dept : undefined
    if (typeof dept === 'string' && dept) return dept
  }
  return undefined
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

/* ---------------- the mock (behind !LIVE only — never reaches the served app) ---------------- */

/** A realistic multi-agent snapshot, shaped exactly like projects.py `snapshot()`, so the vite-dev
 *  app and the unit tests have something true to render. The served app never sees it. */
export function mockProjectSnapshot(id?: string): ProjectSnapshot {
  const pid = id && /^prj_[0-9a-f]{12}$/.test(id) ? id : 'prj_0000000a1b2c'
  return {
    project: {
      id: pid,
      request_id: 'req-12',
      title: 'Inbox digest agent',
      status: 'running',
      failure_policy: 'stop_branch',
      decide_for_me: false,
      paused: false,
      review_loops: 0,
      caps: { plan: [{ ref: 'a1', dept: 'pulse' }] },
      budget_credits: 4000,
      budget_usd: 20,
      created_at: '2026-11-02T09:00:00Z',
      ended_at: null,
      stop_reason: '',
    },
    nodes: [
      { id: 'nd_000000000001', project_id: pid, role: 'planner', runtime: 'inline', state: 'done', attempt: 1, created_at: '2026-11-02T09:00:05Z' },
      { id: 'nd_000000000002', project_id: pid, task_id: 'tsk_000000000002', role: 'worker', runtime: 'engine', plan_ref: 'a1', title: 'Read Gmail (read-only)', state: 'done', attempt: 1, calls: 6, usd: 0.82, minutes: 3.4, depends_on: [], scope: ['digest/'], created_at: '2026-11-02T09:01:00Z' },
      { id: 'nd_000000000003', project_id: pid, task_id: 'tsk_000000000003', role: 'worker', runtime: 'engine', plan_ref: 'a2', title: 'Build the digest', state: 'running', attempt: 2, calls: 9, usd: 1.41, minutes: 5.1, depends_on: ['nd_000000000002'], scope: ['digest/'], created_at: '2026-11-02T09:05:00Z' },
      { id: 'nd_000000000004', project_id: pid, task_id: 'tsk_000000000004', role: 'worker', runtime: 'engine', plan_ref: 'a3', title: 'Send it on Slack', state: 'queued', attempt: 1, calls: null, usd: null, minutes: null, depends_on: ['nd_000000000003'], scope: ['digest/send.py'], created_at: '2026-11-02T09:05:02Z' },
      { id: 'nd_000000000005', project_id: pid, task_id: 'tsk_000000000005', role: 'reviewer', runtime: 'engine', plan_ref: 'rev', title: 'Check against the brief', state: 'planned', attempt: 1, calls: null, usd: null, minutes: null, depends_on: ['nd_000000000004'], created_at: '2026-11-02T09:05:03Z' },
    ],
    edges: [
      { from: 'nd_000000000002', to: 'nd_000000000003', kind: 'depends_on' },
      { from: 'nd_000000000003', to: 'nd_000000000004', kind: 'depends_on' },
      { from: 'nd_000000000004', to: 'nd_000000000005', kind: 'depends_on' },
      { from: 'nd_000000000002', to: 'nd_000000000004', kind: 'conflict' },
    ],
    caps: { plan: [{ ref: 'a1', dept: 'pulse' }], conflict_edges: [] },
    spend: { calls: 15, usd: 2.23, unpriced: 0 },
    approvals: [],
    cards: [
      {
        type: 'node_approval',
        project_id: pid,
        approval_id: 'ap_0000000000a1',
        kind: 'tier',
        tier: 3,
        node_id: 'nd_000000000004',
        question: 'Send it on Slack asks to use the Slack app. Allow it?',
        options: ['allow_once', 'allow_project', 'deny'],
        expires_at: '2026-11-03T09:00:00Z',
        item: '',
      },
    ],
    system_cards: [
      {
        type: 'system_permission',
        project_id: pid,
        approval_id: 'ap_0000000000b2',
        item: 'automation',
        label: 'Your computer must allow Sutra to control other apps.',
        level: 'write',
        steps: ['Open System Settings → Privacy & Security → Automation.', 'Turn on Sutra Pro.'],
        platform: 'macos',
        options: ['check_again', 'skip'],
        affects: ['Send it on Slack'],
      },
    ],
    questions: [
      {
        node_id: 'nd_000000000003',
        message_id: 42,
        session_id: 'cs_0000000003de',
        text: 'Keep working on the digest, or take it as it is?',
        options: ['Keep working', 'Take it as it is'],
      },
    ],
    request:
      'Build an agent that reads my Gmail and sends me a short Slack digest every morning.\n\nOnly the lead gets it. Keep it to five lines.',
    last_message_seq: 3,
  }
}

export function mockProjectAudit(): AuditRow[] {
  return [
    { seq: 1, at: '2026-11-02T09:00:05Z', action: 'project.created', actor: 'owner', node_id: null, reason: '', decision: 'n/a' },
    { seq: 2, at: '2026-11-02T09:00:30Z', action: 'plan.accepted', actor: 'owner', node_id: null, reason: '', decision: 'yes' },
    { seq: 3, at: '2026-11-02T09:01:00Z', action: 'node.spawned', actor: 'conductor', node_id: 'nd_000000000002', reason: '', decision: 'n/a' },
    { seq: 4, at: '2026-11-02T09:04:30Z', action: 'node.done', actor: 'conductor', node_id: 'nd_000000000002', reason: '', decision: 'n/a' },
    { seq: 5, at: '2026-11-02T09:04:40Z', action: 'tool.used', actor: 'worker', node_id: 'nd_000000000002', reason: 'read brief.md, 3 times', decision: 'n/a' },
    { seq: 6, at: '2026-11-02T09:05:00Z', action: 'node.rework', actor: 'reviewer', node_id: 'nd_000000000003', reason: 'the digest was too long', decision: 'n/a' },
  ]
}

export function mockProjectMessages(): NodeMessage[] {
  return [
    { v: 1, seq: 1, at: '2026-11-02T09:04:35Z', from: { node_id: 'nd_000000000002' }, to: { node_id: 'nd_000000000003' }, kind: 'handoff', body: { node_id: 'nd_000000000002', status: 'done', files: [{ path: 'digest/reader.py' }], changes: ['digest/reader.py'] } },
    { v: 2, seq: 2, at: '2026-11-02T09:06:00Z', from: { node_id: 'nd_000000000005' }, to: { node_id: 'nd_000000000003' }, kind: 'verdict', body: { verdict: 'changes', summary: 'Trim the digest to five lines.' } },
    { v: 3, seq: 3, at: '2026-11-02T09:06:05Z', from: { node_id: 'nd_000000000003' }, to: { node_id: 'nd_000000000004' }, kind: 'gate_request', body: 'asked to go ahead' },
  ]
}
