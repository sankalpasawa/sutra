/** The Agent Org wire as the server returns it (GET /api/graph, /api/chart, /api/chart/changes, /api/find), for the tests of the
 *  org hooks, mappers and graph panes. Test-only: never import this from production source. */
import type { ChartChangeOut, ChartNodeOut, FindOut, GraphViewOut } from '../../../api/graph'

/** A small workflow graph shaped like a GraphView: a root, one team with its functions and one step. */
export const WORKFLOW_FIXTURE: GraphViewOut = {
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

/** A small org chart (root, departments, a division). */
export const CHART_FIXTURE: ChartNodeOut[] = [
  { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null, position: 0 },
  { id: 'growth', kind: 'department', name: 'Growth', parent_id: 'root', position: 0, purpose: 'Bring Sutra Pro to the people who need it' },
  { id: 'brand', kind: 'division', name: 'Brand', parent_id: 'growth', position: 0 },
  { id: 'ops', kind: 'department', name: 'Operations', parent_id: 'root', position: 1, purpose: 'Keep the lights on' },
]

/** GET /api/chart as the server wraps it. */
export const CHART_VIEW_FIXTURE = { version: 1, nodes: CHART_FIXTURE }

/** A small change log (oldest first on the wire; the panel sorts newest-first). */
export const CHANGES_FIXTURE: ChartChangeOut[] = [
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

/** A find answer: one team and one chat hit. */
export const FIND_FIXTURE: FindOut = {
  teams: [{ team_id: 'growth', team_name: 'Growth', node_id: 'growth', kind: 'department', address: 'Growth', matched_on: ['name'], snippet: '' }],
  counts: { department: 1, division: 0 },
  truncated: false,
  messages: [{ session_id: 'cs_0000000000aa', message_id: 4, title: 'Growth chat', snippet: 'the landing copy', at: '2026-12-03T09:00:00Z', archived: false }],
}
