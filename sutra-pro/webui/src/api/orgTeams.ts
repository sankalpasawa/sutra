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

/* ---------------- the one tone of a team ----------------
 * Every surface that shows a team's state (sidebar dot, Agent Org card, Start picker, Map, team page header) reads it
 * from teamTone, so two dots for one team can never disagree. It ports project_rail.js stateOf (the old rail). */

export type TeamTone = 'needs' | 'making' | 'problem' | 'done' | 'idle'

/** The words a first-time owner reads for each tone (project_rail.js WORDS). */
export const TEAM_WORDS: Record<TeamTone, string> = {
  needs: 'Needs your answer',
  making: 'Being made',
  problem: 'Something broke',
  done: 'Done',
  idle: 'Not started yet',
}

const MAKING = ['running', 'waiting']
const DONE = ['filed', 'done_unchecked', 'left_open']
/** A team idle again after its last run finished (last_status) is Done. */
const FINISHED = ['done', 'done_with_open_items']

/** Pure: a department + whether it has an open question → its tone. Order, as the old rail: needs, then fault, then making
 *  (running, waiting or a live task), then done, then a crashed last run, then idle. A team running again after a crash
 *  is being made, not broken. */
export function teamTone(d: DepartmentWire, asked: boolean): TeamTone {
  const status = clean(d.node_status)
  if (asked || status === 'waiting_on_you') return 'needs'
  if (status === 'fault') return 'problem'
  if (MAKING.includes(status) || ID.test(clean(d.live_task_id))) return 'making'
  if (DONE.includes(status) || FINISHED.includes(clean(d.last_status))) return 'done'
  if (clean(d.last_status) === 'crashed') return 'problem'
  return 'idle'
}

/** A team as every list in the app shows it. `name` is the owner's name for it ("sutra-pulse"), not the id. */
export interface TeamRow {
  id: string
  name: string
  tone: TeamTone
  word: string
  /** The team's own chat session (DepartmentOut.session_id), when it has one. */
  sessionId: string | null
}

const askedTeams = (needs: NeedsYouWire[]): Set<string> =>
  new Set((Array.isArray(needs) ? needs : []).map((n) => n?.dept_id).filter((x): x is string => typeof x === 'string'))

const validTeams = (departments: DepartmentWire[]): DepartmentWire[] =>
  (Array.isArray(departments) ? departments : []).filter((d) => d && ID.test(clean(d.id)))

/** Pure: the departments + the open-item teams → the shared team rows, in chart order. */
export function mapTeamRows(departments: DepartmentWire[], needs: NeedsYouWire[]): TeamRow[] {
  const asked = askedTeams(needs)
  return validTeams(departments).map((d) => {
    const id = clean(d.id)
    const tone = teamTone(d, asked.has(id))
    return { id, name: clean(d.name) || id, tone, word: TEAM_WORDS[tone], sessionId: clean(d.session_id) || null }
  })
}

/** Pure: the departments + the open-item teams → the team-card views (ports teamCardsHtml). */
export function mapTeamCards(departments: DepartmentWire[], needs: NeedsYouWire[]): TeamCardView[] {
  const asked = askedTeams(needs)
  return validTeams(departments)
    .map((d) => {
      const id = clean(d.id)
      const tone = teamTone(d, asked.has(id))
      const word = TEAM_WORDS[tone]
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

/** GET /api/departments + GET /api/needs-you: the one read pair every team list is built from. */
async function fetchTeamSource(): Promise<{ departments: DepartmentWire[]; needs: NeedsYouWire[] }> {
  const [departments, needs] = await Promise.all([
    api.get<DepartmentWire[]>('/api/departments'),
    api.get<NeedsYouWire[]>('/api/needs-you').catch(() => [] as NeedsYouWire[]),
  ])
  return { departments: Array.isArray(departments) ? departments : [], needs: Array.isArray(needs) ? needs : [] }
}

/** GET /api/departments + GET /api/needs-you → the team-card views. */
export async function fetchTeamCards(): Promise<TeamCardView[]> {
  const { departments, needs } = await fetchTeamSource()
  return mapTeamCards(departments, needs)
}

/** GET /api/departments + GET /api/needs-you → the shared team rows (read through hooks/useTeamList.ts). */
export async function fetchTeamRows(): Promise<TeamRow[]> {
  const { departments, needs } = await fetchTeamSource()
  return mapTeamRows(departments, needs)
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
