/** The project page's three reads as the server answers them (GET /api/projects/{id}, /audit, /messages: projects.py `snapshot()`,
 *  nodes_store.py `audit_rows()` / `PostedMessage.as_dict()`), plus the route table a mounted ProjectScreen needs. Test-only: never
 *  import this from production source. */
import type { AuditRow, NodeMessage, ProjectSnapshot } from '../../../api/project'
import type { RouteTable } from '../../liveHarness'
import { liveTeams } from '../../../screens/project/quiet'
import { QUIET_STATE, stripRoutes } from '../../stripKit'

export const PID = 'prj_0000000a1b2c'
export const DEPT = 'pulse'

export function projectSnapshot(overrides: Partial<ProjectSnapshot['project']> = {}): ProjectSnapshot {
  return {
    project: {
      id: PID,
      request_id: 'req-12',
      title: 'Launch notes site',
      status: 'running',
      failure_policy: 'stop_branch',
      decide_for_me: false,
      paused: false,
      review_loops: 0,
      caps: { plan: [{ ref: 'a1', dept: DEPT }] },
      budget_credits: 4000,
      budget_usd: 20,
      created_at: '2026-11-02T09:00:00Z',
      ended_at: null,
      stop_reason: '',
      ...overrides,
    },
    nodes: [
      { id: 'nd_000000000001', project_id: PID, role: 'planner', runtime: 'inline', state: 'done', attempt: 1, created_at: '2026-11-02T09:00:05Z' },
      { id: 'nd_000000000002', project_id: PID, task_id: 'tsk_000000000002', role: 'worker', runtime: 'engine', plan_ref: 'a1', title: 'Collect the notes', state: 'done', attempt: 1, calls: 6, usd: 0.82, minutes: 3.4, depends_on: [], created_at: '2026-11-02T09:01:00Z' },
      { id: 'nd_000000000003', project_id: PID, task_id: 'tsk_000000000003', role: 'worker', runtime: 'engine', plan_ref: 'a2', title: 'Build the site', state: 'running', attempt: 1, calls: 9, usd: 1.41, minutes: 5.1, depends_on: ['nd_000000000002'], created_at: '2026-11-02T09:05:00Z' },
    ],
    edges: [{ from: 'nd_000000000002', to: 'nd_000000000003', kind: 'depends_on' }],
    caps: { plan: [{ ref: 'a1', dept: DEPT }], conflict_edges: [] },
    spend: { calls: 15, usd: 2.23, unpriced: 0 },
    approvals: [],
    cards: [],
    system_cards: [],
    questions: [],
    request: 'Build a one-page site for the launch notes.\n\nKeep it to five sections.',
    last_message_seq: 1,
  }
}

export const AUDIT: AuditRow[] = [
  { seq: 1, at: '2026-11-02T09:00:05Z', action: 'project.created', actor: 'owner', node_id: null, reason: '', decision: 'n/a' },
  { seq: 2, at: '2026-11-02T09:01:00Z', action: 'node.spawned', actor: 'conductor', node_id: 'nd_000000000002', reason: '', decision: 'n/a' },
]

export const MESSAGES: NodeMessage[] = [
  { v: 1, seq: 1, at: '2026-11-02T09:04:35Z', from: { node_id: 'nd_000000000002' }, to: { node_id: 'nd_000000000003' }, kind: 'handoff', body: { node_id: 'nd_000000000002', status: 'done', files: [{ path: 'notes.md' }], changes: ['notes.md'] } },
]

/** The quiet verdict the page reads for each team that has a step under way (D611): `GET /api/state?dept=&since=<past the end>`; these runs say nothing is quiet. */
export const quietRoutes = (snapshot: ProjectSnapshot, state: object = QUIET_STATE): RouteTable =>
  Object.fromEntries(liveTeams(snapshot).map((dept) => [`GET /api/state?dept=${dept}&since=1000000000`, state]))

/** The reads the project page makes for `PID`, exact keys. Spread it, then add or override what a test is about. */
export function projectPageRoutes(snapshot: ProjectSnapshot = projectSnapshot()): RouteTable {
  return {
    ...quietRoutes(snapshot),
    [`GET /api/projects/${PID}`]: snapshot,
    [`GET /api/projects/${PID}/audit?after=0&limit=500`]: AUDIT,
    [`GET /api/projects/${PID}/messages?after=0&limit=500`]: MESSAGES,
    [`GET /api/teams/${DEPT}/files`]: {
      files: [],
      totals: { files: 0, bytes: 0, chars: 0 },
      mode: 'whole',
      limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000 },
    },
    // The work tab's five-agent strip
    ...stripRoutes(DEPT),
    // the Page tab: does the plan's team have a page? (this one made none, so the tab is absent)
    [`GET /api/artifacts?dept=${DEPT}`]: { deliverables: [], records: [] },
    [`GET /api/chats?node_id=${DEPT}`]: [],
    'GET /api/needs-you': [],
    // the crumb above the title: the team list and the owner's sections (the team "Pulse" is filed under no section)
    'GET /api/departments': [{ id: DEPT, name: 'Pulse', purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [] }],
    'GET /api/sections': { version: 1, sections: [] },
  }
}
