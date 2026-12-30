/** A project of three teams as the server answers for it (GET /api/projects/{id}, /audit, /messages: projects.py `snapshot()`, nodes_store.py `audit_rows()` /
 *  `PostedMessage.as_dict()`), what each of the teams answers for its own run, and the route table that a mounted ProjectScreen needs. Words is finished,
 *  Pages is at work with two builders, Launch waits for Pages. Test-only: never import this from production source. */
import type { AuditRow, NodeMessage, ProjectNode, ProjectSnapshot } from '../../../api/project'
import type { RouteTable } from '../../liveHarness'

export const PID = 'prj_0000000a1b2c'
export const WORDS = 'nd_000000000002', PAGES = 'nd_000000000003', LAUNCH = 'nd_000000000004'
const DAY = '2026-11-02T'

const node = (id: string, over: Partial<ProjectNode>): ProjectNode => ({ id, project_id: PID, role: 'worker', runtime: 'engine', state: 'planned', attempt: 1, depends_on: [], created_at: `${DAY}09:01:00Z`, ...over })

export function projectSnapshot(project: Partial<ProjectSnapshot['project']> = {}, over: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return {
    project: { id: PID, request_id: 'req-12', title: 'Launch notes site', status: 'running', failure_policy: 'stop_branch', decide_for_me: false, paused: false, review_loops: 0, caps: {}, budget_credits: 4000, budget_usd: 20, created_at: `${DAY}09:00:00Z`, ended_at: null, stop_reason: '', ...project },
    nodes: [
      node('nd_000000000001', { role: 'planner', runtime: 'inline', state: 'done' }),
      node(WORDS, { task_id: 'tsk_000000000002', plan_ref: 'a1', title: 'Write the notes', dept_id: 'words', run_id: 'j2-words', state: 'done', calls: 6, usd: 0.82, minutes: 3.4, scope: ['words/'], ended_at: `${DAY}09:04:35Z` }),
      node(PAGES, { task_id: 'tsk_000000000003', plan_ref: 'a2', title: 'Build the site', dept_id: 'pages', run_id: 'j2-pages', state: 'running', calls: 9, usd: 1.41, minutes: 5.1, scope: ['site/'], depends_on: [WORDS] }),
      node(LAUNCH, { task_id: 'tsk_000000000004', plan_ref: 'a3', title: 'Put it online', dept_id: 'launch', run_id: null, depends_on: [PAGES] }),
    ],
    edges: [{ from: WORDS, to: PAGES, kind: 'depends_on' }, { from: PAGES, to: LAUNCH, kind: 'depends_on' }],
    caps: {},
    spend: { calls: 15, usd: 2.23, unpriced: 0 },
    approvals: [],
    cards: [],
    system_cards: [],
    questions: [],
    request: 'Build a one-page site for the launch notes.\n\nKeep it to five sections.',
    last_message_seq: 1,
    ...over,
  }
}
/** The same project with some of its steps in another state. */
export const withNodes = (s: ProjectSnapshot, change: Record<string, Partial<ProjectNode>>): ProjectSnapshot => ({ ...s, nodes: s.nodes.map((n) => ({ ...n, ...change[n.id] })) })

export const AUDIT: AuditRow[] = [
  { seq: 1, at: `${DAY}09:00:05Z`, action: 'project.created', actor: 'owner', node_id: null, reason: '', decision: 'n/a' },
  { seq: 2, at: `${DAY}09:01:00Z`, action: 'node.spawned', actor: 'conductor', node_id: WORDS, reason: '', decision: 'n/a' },
]
export const MESSAGES: NodeMessage[] = [
  { v: 1, seq: 1, at: `${DAY}09:04:35Z`, from: { node_id: WORDS }, to: { node_id: PAGES }, kind: 'handoff', body: { node_id: WORDS, status: 'done', files: [{ path: 'notes.md' }], changes: ['words/notes.md'] } },
]

/* ---------------- one team ---------------- */

type Flow = [id: string, name: string, status: 'done' | 'running' | 'planned', files?: string[], reads?: string[]]
export interface TeamWire {
  id: string
  name: string
  flows: Flow[]
  /** What differs from a run at rest, as `GET /api/state` writes it. */
  state?: Record<string, unknown>
  /** The file of its page, when it made one. */
  page?: string
}
export const TEAM: Record<'words' | 'pages' | 'launch', TeamWire> = {
  words: { id: 'words', name: 'Words', flows: [['W-1', 'Voice', 'done', ['voice.md']], ['W-2', 'Notes', 'done', ['notes.md'], ['W-1']]], state: { status: 'idle', step: 8, outcome: 'Done: every text is written.' } },
  pages: { id: 'pages', name: 'Pages', flows: [['W-1', 'Frame', 'done', ['index.html']], ['W-2', 'Sections', 'running', [], ['W-1']], ['W-3', 'Contact', 'running', [], ['W-1']], ['W-4', 'On a phone', 'planned', [], ['W-2', 'W-3']]], state: { status: 'running', step: 6, live: { 'W-2': { call: 7, since: 1793610600, step: 6, tool: 'Writing sections.html', tools: 2 }, 'W-3': { call: 8, since: 1793610660, step: 6, tool: 'Writing contact.html', tools: 1 } } } },
  launch: { id: 'launch', name: 'Launch', flows: [] },
}

/** What the server answers for a run nothing scored (`GET /api/audit-scores`, D569). */
const NOTHING_SCORED = { workflow: { score: null, gate: 0.8, passed: null }, steps: [], files: [] }
export const teamState = (t: TeamWire): Record<string, unknown> => ({ status: 'idle', step: 6, run_id: `j2-${t.id}`, dept_id: t.id, outcome: '', paused: null, chat: [], total: 0, live: {}, call_log: [], ...t.state })

/** Every read of one team, exact keys. A team with no workflow has no run yet: the engine answers 404 for it. */
export function teamRoutes(t: TeamWire): RouteTable {
  const none = (): Response => new Response('{"error":"no run"}', { status: 404, headers: { 'Content-Type': 'application/json' } })
  const run = t.flows.length > 0, d = `dept=${t.id}`, made = t.flows.flatMap(([id, , , files = []]) => files.map((file) => ({ id, file })))
  const workflows = t.flows.map(([id, name, status, files = [], reads = []]) => ({ id, name, status, box: '', atoms: status === 'done' ? 'done' : '', checks: status === 'done' ? { passed: 3, run: 3 } : { passed: 0, run: 0 }, reads, out: [], purpose: '', stage: 'build', cycle: 1, later: '', revises: '', plans: [], files: files.map((path) => ({ path, size: 10, t: '' })), given: [] }))
  const chat = `cs_dept_${t.id}`
  return {
    [`GET /api/departments/${t.id}`]: { id: t.id, name: t.name, purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: chat, functions: [] },
    [`GET /api/state?${d}&since=0`]: run ? teamState(t) : none,
    [`GET /api/map?${d}`]: run ? { schema: 'map/1', run: `j2-${t.id}`, live: false, state: { label: '', status: '' }, checks: { passed: 0, run: 0 }, nodes: [], edges: [], workflows, groups: [], not_recorded: [] } : none,
    [`GET /api/artifacts?${d}`]: { deliverables: made.map(({ id, file }) => ({ name: file, label: file, form: file === t.page ? 'page' : 'doc', file, type: '', workflows: [id] })), records: [] },
    [`GET /api/artifacts/groups?${d}`]: { schema: 'artifacts-groups/1', main: null, groups: [] },
    [`GET /api/artifact?name=receipts.jsonl&${d}`]: none,
    [`GET /api/artifact?name=graph.json&${d}`]: none,
    [`GET /api/board?${d}`]: { entries: [] },
    [`GET /api/audit-scores?${d}`]: NOTHING_SCORED,
    [`GET /api/run-templates?${d}&run=j2-${t.id}`]: { decisions: [] },
    [`GET /api/teams/${t.id}/files`]: { files: [], totals: { files: 0, bytes: 0, chars: 0 }, mode: 'whole', limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000 } },
    [`GET /api/teams/${t.id}/agents`]: [],
    [`GET /api/chats/${chat}`]: { id: chat, node_id: t.id, kind: 'department', title: t.name, writable: true, status: 'active', last_message_id: 0 },
    [`GET /api/chats/${chat}/messages?after=0&limit=200`]: { messages: [], next_after: 0 },
    [`GET /api/chats/${chat}/turn`]: { live: false, state: 'idle' },
    [`GET /api/chats/${chat}/providers`]: { providers: [], chosen: null, kind: 'department', agent: null, own: null, effective: { source: 'default' }, ask: false },
  }
}

/** The three reads of the project alone, exact keys. */
export const projectReads = (snapshot: ProjectSnapshot = projectSnapshot()): RouteTable => ({
  [`GET /api/projects/${PID}`]: snapshot,
  [`GET /api/projects/${PID}/audit?after=0&limit=500`]: AUDIT,
  [`GET /api/projects/${PID}/messages?after=0&limit=500`]: MESSAGES,
  // later reads ask only for what came since
  [`GET /api/projects/${PID}/audit?after=2&limit=500`]: [],
  [`GET /api/projects/${PID}/messages?after=1&limit=500`]: [],
})

/** Every read that the page of `PID` makes. Spread it, then add or override what a test is about. */
export const projectPageRoutes = (snapshot: ProjectSnapshot = projectSnapshot()): RouteTable => ({
  ...projectReads(snapshot),
  ...teamRoutes(TEAM.words),
  ...teamRoutes(TEAM.pages),
  ...teamRoutes(TEAM.launch),
  'GET /api/needs-you': [],
  'GET /api/departments': Object.values(TEAM).map((t) => ({ id: t.id, name: t.name, purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [] })),
  'GET /api/sections': { version: 1, sections: [] },
})
