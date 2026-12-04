/** Agent Org team cards — the data for the per-team cards above the graph (ports the team-card half of
 *  orgchart_view.js). A card shows a team's name, purpose, live state and its five function agents.
 *
 *  Backend (reads, no token):
 *    GET /api/departments   sutra_app/orchestrator/api/departments.py:43 -> DepartmentOut[]  (chart order)
 *      DepartmentOut        sutra_app/orchestrator/models.py:635  {id, name, purpose, node_status, live_task_id,
 *                           last_status, session_id, functions: FunctionChip[]}
 *      FunctionChip         sutra_app/orchestrator/models.py:628  {id, fn, status, chat_session_id}
 *    GET /api/needs-you     sutra_app/orchestrator/api/chat.py:80  -> NeedsYouOut[]  (a team with an open item asks)
 *      NeedsYouOut          sutra_app/orchestrator/models.py:707  {..., dept_id, ...}
 *
 *  LIVE reads these; on error the screen shows an honest empty state. The mock is for vite dev / tests. */
import { api } from './client'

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
export type FunctionName = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit'

export interface FunctionChipWire {
  id?: string
  fn?: FunctionName
  status?: NodeState
  chat_session_id?: string | null
}
export interface DepartmentWire {
  id?: string
  name?: string
  purpose?: string
  node_status?: NodeState
  live_task_id?: string | null
  last_status?: string | null
  session_id?: string | null
  functions?: FunctionChipWire[]
}
export interface NeedsYouWire {
  dept_id?: string | null
}

/* ---------------- the view ---------------- */

const AGENTS: Record<FunctionName, string> = {
  identity: 'Asha, talks to you',
  adaptation: 'Planner, plans the work',
  priority: 'Budget lead, picks what comes first',
  coordination: 'Scheduler, hands out the work',
  audit: 'Nora, checks the work',
}
const AGENT_ORDER: FunctionName[] = ['identity', 'adaptation', 'priority', 'coordination', 'audit']
/** A node state → [a dot tone, the words]. */
const STATE: Record<string, [string, string]> = {
  running: ['making', 'Working'],
  waiting: ['making', 'Waiting its turn'],
  waiting_on_you: ['needs', 'Needs your answer'],
  fault: ['problem', 'Something broke'],
  filed: ['done', 'Done'],
  done_unchecked: ['done', 'Done'],
  left_open: ['done', 'Done, with open items'],
  idle: ['idle', 'Resting'],
  not_made: ['idle', 'Not started yet'],
}
const ID = /^[A-Za-z0-9_.:-]{1,120}$/

export interface TeamFunctionView {
  fn: FunctionName
  who: string
  tone: string
  word: string
}
export interface TeamCardView {
  id: string
  name: string
  purpose: string
  tone: string
  word: string
  href: string
  functions: TeamFunctionView[]
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '')

function teamState(d: DepartmentWire, asked: boolean): [string, string] {
  const s = clean(d.node_status)
  if (asked) return STATE.waiting_on_you
  if (s === 'idle' && (d.last_status === 'done' || d.last_status === 'done_with_open_items')) return ['done', 'Done']
  return s in STATE ? STATE[s] : STATE.idle
}

/** Pure: the departments + the open-item teams → the team-card views (ports teamCardsHtml). */
export function mapTeamCards(departments: DepartmentWire[], needs: NeedsYouWire[]): TeamCardView[] {
  const asked = new Set((Array.isArray(needs) ? needs : []).map((n) => n?.dept_id).filter((x): x is string => typeof x === 'string'))
  return (Array.isArray(departments) ? departments : [])
    .filter((d) => d && ID.test(clean(d.id)))
    .map((d) => {
      const id = clean(d.id)
      const [tone, word] = teamState(d, asked.has(id))
      const functions = (Array.isArray(d.functions) ? d.functions : [])
        .filter((f): f is FunctionChipWire & { fn: FunctionName } => !!f && typeof f.fn === 'string' && (f.fn as string) in AGENTS)
        .sort((a, b) => AGENT_ORDER.indexOf(a.fn) - AGENT_ORDER.indexOf(b.fn))
        .map((f) => {
          const [ft, fw] = (f.status && f.status in STATE ? STATE[f.status] : STATE.idle) as [string, string]
          return { fn: f.fn, who: AGENTS[f.fn], tone: ft, word: fw }
        })
      return { id, name: clean(d.name) || id, purpose: clean(d.purpose), tone, word, href: `/d/${encodeURIComponent(id)}/?view=detail`, functions }
    })
}

/** GET /api/departments + GET /api/needs-you → the team-card views. */
export async function fetchTeamCards(): Promise<TeamCardView[]> {
  const [departments, needs] = await Promise.all([
    api.get<DepartmentWire[]>('/api/departments'),
    api.get<NeedsYouWire[]>('/api/needs-you').catch(() => [] as NeedsYouWire[]),
  ])
  return mapTeamCards(Array.isArray(departments) ? departments : [], Array.isArray(needs) ? needs : [])
}

/* ---------------- mock (vite dev / tests only) ---------------- */

export const MOCK_DEPARTMENTS: DepartmentWire[] = [
  {
    id: 'growth',
    name: 'Growth',
    purpose: 'Bring Sutra Pro to the people who need it',
    node_status: 'running',
    functions: [
      { id: 'growth.identity', fn: 'identity', status: 'done_unchecked' },
      { id: 'growth.adaptation', fn: 'adaptation', status: 'idle' },
      { id: 'growth.priority', fn: 'priority', status: 'running' },
      { id: 'growth.coordination', fn: 'coordination', status: 'waiting' },
      { id: 'growth.audit', fn: 'audit', status: 'waiting_on_you' },
    ],
  },
  { id: 'ops', name: 'Operations', purpose: 'Keep the lights on', node_status: 'idle', last_status: 'done', functions: [] },
]
export const MOCK_NEEDS: NeedsYouWire[] = [{ dept_id: 'growth' }]
