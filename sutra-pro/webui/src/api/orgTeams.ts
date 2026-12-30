/** The teams of the owner, as every list of the app shows them: GET /api/departments (in chart order) and GET /api/needs-you (a team with an open item asks).
 *  Read through hooks/useTeamList.ts, so that every page says the same of a team. */
import type { NeedsYouItem } from './attention'
import { api } from './client'
import { WAITING_WORD } from './teamRun'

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
  /** D699: the newest task, the one "Continue from where it stopped" continues. */
  last_task_id?: string | null
  /** Its newest work ended because the app was closed: nothing broke, and nobody pressed Stop. */
  app_closed?: boolean
  /** The runs of it that ended this way. */
  closed_runs?: readonly string[]
  session_id?: string | null
  /** The newest project that it is one of several teams of. */
  project_id?: string | null
  functions?: FunctionChipWire[]
}
/* ---------------- the view ---------------- */

/** What a team whose boxes are done but whose checks did not pass says (the map's own words, `done · checks did not pass`, D598): never plain "Done". */
export const UNCHECKED_WORDS = 'Done, checks did not pass'
/** One that ended although not everything you asked for is met: never plain "Done" either. */
const OPEN_WORDS = 'Done, with something left open'
const ID = /^[A-Za-z0-9_.:-]{1,120}$/

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '')

/* ---------------- the one tone of a team ----------------
 * Every surface that shows a team's state (the sidebar, the Agent Org, the Start picker, Map, team page header) reads it
 * from teamTone, so two dots for one team can never disagree. */

export type TeamTone = 'needs' | 'making' | 'problem' | 'done' | 'idle'

/** The words a first-time owner reads for each tone. */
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
const STOPPED = ['stopped', 'cancelled']
const QUEUED = ['blocked', 'queued']

/** Pure: a department + whether it has an open question → its tone. Order: needs, then fault, then making
 *  (running, waiting or a live task), then done, then a crashed last run, then idle. That the app was closed is no fault. A team running again after a crash
 *  is being made, not broken. */
export function teamTone(d: DepartmentWire, asked: boolean): TeamTone {
  const status = clean(d.node_status)
  if (asked || status === 'waiting_on_you') return 'needs'
  if (status === 'fault' && !d.app_closed) return 'problem'
  if (MAKING.includes(status) || ID.test(clean(d.live_task_id))) return 'making'
  if (DONE.includes(status) || FINISHED.includes(clean(d.last_status))) return 'done'
  if (clean(d.last_status) === 'crashed' && !d.app_closed) return 'problem'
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
  /** What the team is for, in its own words ('' when it has none). */
  purpose: string
  /** Its last run ended with something left open. */
  open?: boolean
  /** The project that it is one of several teams of. */
  project?: string
  /** Its last run was stopped before it ended. */
  stopped?: boolean
  /** Its run stands in line: another one has to end first. */
  queued?: boolean
  /** Seconds the team's live run has had nothing active (D611), only on a row `withQuiet` changed to Waiting. */
  quietS?: number
}

/** Why a new request cannot begin in this project now, after its name; '' when it can. The server has the last word (409). */
export const whyNoStart = (t: Pick<TeamRow, 'tone' | 'queued'>): string => (t.tone === 'needs' ? 'waits for your answer' : t.queued ? 'waits for its turn' : t.tone === 'making' ? 'is at work' : '')


/** Pure: the departments + the open questions → the shared team rows, in chart order. */
export function mapTeamRows(departments: readonly DepartmentWire[], needs: ReadonlyArray<Pick<NeedsYouItem, 'deptId' | 'depts'>>): TeamRow[] {
  const asked = new Set(needs.flatMap((n) => [n.deptId, ...(n.depts ?? [])]))
  return departments.filter((d) => ID.test(clean(d?.id))).map((d) => {
    const id = clean(d.id)
    const tone = teamTone(d, asked.has(id)), last = clean(d.last_status)
    const stopped = tone === 'idle' && (STOPPED.includes(last) || d.app_closed === true)
    const queued = tone !== 'needs' && clean(d.node_status) !== 'running' && QUEUED.includes(last)
    const open = tone === 'done' && !queued && (last === 'done_with_open_items' || clean(d.node_status) === 'left_open')
    return {
      id,
      name: clean(d.name) || id,
      tone,
      word: queued ? 'Waits for its turn' : stopped ? 'Stopped' : tone === 'done' && clean(d.node_status) === 'done_unchecked' ? UNCHECKED_WORDS : open ? OPEN_WORDS : TEAM_WORDS[tone],
      sessionId: clean(d.session_id) || null,
      purpose: clean(d.purpose),
      ...(clean(d.project_id) ? { project: clean(d.project_id) } : {}),
      ...(open ? { open } : {}),
      ...(stopped ? { stopped } : {}),
      ...(queued ? { queued } : {}),
    }
  })
}

/** A team that is being made and whose live run has had nothing active says Waiting, the word the team page says, not "Being made" (D611, D621). `quiet` is the shared
 *  verdict of each team (`hooks/useTeamQuiet`: `quiet.seconds` of `GET /api/state?dept=`, the engine's own).  A team with no verdict, or one that is not being made, keeps the word it has. Pure: rows and verdicts in, rows out. */
export function applyQuiet(rows: TeamRow[], quiet: Readonly<Record<string, number | null>>): TeamRow[] {
  let changed = false
  const out = rows.map((row) => {
    const quietS = quiet[row.id]
    if (row.tone !== 'making' || typeof quietS !== 'number') return row
    changed = true
    return { ...row, word: WAITING_WORD, quietS }
  })
  return changed ? out : rows // the very list the store holds when no verdict applies: every surface then shares one array
}

export async function fetchDepartments(): Promise<DepartmentWire[]> {
  const rows = await api.get<DepartmentWire[]>('/api/departments')
  return Array.isArray(rows) ? rows : []
}
