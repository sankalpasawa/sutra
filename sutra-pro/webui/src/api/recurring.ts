/** Settings, Recurring work: /api/recurring (+ /{id}, /{id}/run, /{id}/runs), sutra_app/orchestrator/api/recurring.py. */
import { api } from './client'
import { clean, HM, isObj, num, Refused } from './settings'

const RECURRING_PATH = '/api/recurring'
const REC_ID = /^rec_[0-9a-f]{12}$/
export const MAX_RECURRING = 50 // orchestrator/recurring.py:56
export const MAX_REC_TEXT = 4000 // orchestrator/recurring.py:57

export type Every = 'hour' | 'day' | 'weekdays' | 'week' | 'month'
export const EVERY: Array<[Every, string]> = [
  ['hour', 'Every hour'],
  ['day', 'Every day'],
  ['weekdays', 'Every weekday'],
  ['week', 'Every week'],
  ['month', 'Every month'],
]

export type RunResult = 'skipped' | 'working' | 'held' | 'waiting' | 'done' | 'open_items' | 'crashed' | 'stopped'
export interface RecurringRun {
  id: number
  dueAt: string
  at: string
  trigger: 'schedule' | 'catch_up' | 'manual'
  result: RunResult
  folded: number
  reason: string
}
export interface RecurringTask {
  id: string
  teamId: string
  teamName: string
  text: string
  /** the schedule in the server's words, "Every weekday at 9:00 AM (local)". */
  human: string
  /** the schedule itself, for the form that changes it; null when the server did not send one. */
  schedule: LiveSchedule | null
  enabled: boolean
  pausedReason: string
  nextDueAt: string
  lastRun: RecurringRun | null
  neverFiredOnSchedule: boolean
  /** The team has a question open: a time that comes is left out until it is answered. */
  waitsForYou: boolean
}
export interface Team {
  id: string
  name: string
}

/** `Schedule` (orchestrator/schedule.py): local time, Monday is 0. */
export interface LiveSchedule {
  every?: string
  hour?: number
  minute?: number
  weekday?: number
  day?: number
}
/** `RunOut` (orchestrator/recurring.py:68). */
export interface LiveRun {
  id?: number
  due_at?: string
  at?: string
  trigger?: string
  result?: string
  task_id?: string | null
  folded?: number
  reason?: string
}
/** `RecurringOut` (orchestrator/recurring.py:82). */
export interface LiveRecurring {
  id?: string
  dept_id?: string
  dept_name?: string
  text?: string
  schedule?: LiveSchedule | null
  human?: string
  enabled?: boolean
  paused_reason?: string
  next_due_at?: string | null
  created_at?: string
  last_run?: LiveRun | null
  never_fired_on_schedule?: boolean
  waits_for_you?: boolean
}

const RESULTS: RunResult[] = ['skipped', 'working', 'held', 'waiting', 'done', 'open_items', 'crashed', 'stopped']
const TRIGGERS = ['schedule', 'catch_up', 'manual'] as const

export function mapRun(r: LiveRun): RecurringRun {
  return {
    id: num(r.id) ?? 0,
    dueAt: clean(r.due_at),
    at: clean(r.at),
    trigger: (TRIGGERS as readonly string[]).includes(String(r.trigger)) ? (r.trigger as RecurringRun['trigger']) : 'schedule',
    result: (RESULTS as string[]).includes(String(r.result)) ? (r.result as RunResult) : 'stopped',
    folded: Math.max(0, Math.floor(num(r.folded) ?? 0)),
    reason: clean(r.reason),
  }
}

/** Pure: the standing tasks as listed (oldest first); a row without a valid id is left out. */
export function mapRecurring(rows: LiveRecurring[]): RecurringTask[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => isObj(r) && REC_ID.test(clean(r.id)))
    .map((r) => ({
      id: clean(r.id),
      teamId: clean(r.dept_id),
      teamName: clean(r.dept_name) || clean(r.dept_id),
      text: clean(r.text),
      human: clean(r.human),
      schedule: isObj(r.schedule) ? (r.schedule as LiveSchedule) : null,
      enabled: r.enabled === true,
      pausedReason: clean(r.paused_reason),
      nextDueAt: clean(r.next_due_at),
      lastRun: isObj(r.last_run) ? mapRun(r.last_run) : null,
      neverFiredOnSchedule: r.never_fired_on_schedule === true,
      waitsForYou: r.waits_for_you === true,
    }))
}

export interface RecurringDraft {
  teamId: string
  text: string
  every: Every
  /** HH:MM, for day / weekdays / week. */
  time: string
  /** the minute past the hour, for hour. */
  minute: string
  /** 0 = Monday, for week. */
  weekday: string
  /** 1 to 31, for month; a shorter month runs on its last day. */
  day: string
}
export const DEFAULT_DRAFT: RecurringDraft = { teamId: '', text: '', every: 'weekdays', time: '09:00', minute: '0', weekday: '0', day: '1' }

/** `RecurringIn` (orchestrator/api/recurring.py:31): {dept_id, text, schedule}; `Schedule` (schedule.py:33) is
 *  {every, hour, minute, weekday, day} and nothing else. */
export interface RecurringBody {
  dept_id: string
  text: string
  schedule: { every: Every; hour?: number; minute: number; weekday?: number; day?: number }
}

/** Pure: the add form → the POST body, checked before any request (the server's own rules: a team, words under 4000
 *  characters, at most once an hour, a real time of day). */
export function scheduleBody(draft: RecurringDraft): { ok: boolean; body: RecurringBody | null; error: string } {
  const dept = clean(draft.teamId)
  const words = draft.text.trim()
  if (!dept) return { ok: false, body: null, error: 'Choose the team.' }
  if (!words) return { ok: false, body: null, error: 'Write what the team should do each time.' }
  if (words.length > MAX_REC_TEXT) return { ok: false, body: null, error: `Keep it under ${MAX_REC_TEXT} characters.` }
  if (!EVERY.some(([e]) => e === draft.every)) {
    return { ok: false, body: null, error: 'A schedule runs at most once an hour: choose hour, day, weekday, week or month.' }
  }
  if (draft.every === 'hour') {
    const m = clean(draft.minute)
    if (!/^\d{1,2}$/.test(m) || Number(m) > 59) return { ok: false, body: null, error: 'The minute past the hour is from 0 to 59.' }
    return { ok: true, body: { dept_id: dept, text: words, schedule: { every: 'hour', minute: Number(m) } }, error: '' }
  }
  const t = HM.exec(clean(draft.time))
  if (!t) return { ok: false, body: null, error: 'Choose a time of day, like 09:00.' }
  const schedule: RecurringBody['schedule'] = { every: draft.every, hour: Number(t[1]), minute: Number(t[2]) }
  if (draft.every === 'week') {
    const w = clean(draft.weekday)
    if (!/^[0-6]$/.test(w)) return { ok: false, body: null, error: 'Choose the day of the week.' }
    schedule.weekday = Number(w)
  }
  if (draft.every === 'month') schedule.day = Number(draft.day)
  return { ok: true, body: { dept_id: dept, text: words, schedule }, error: '' }
}

const recPath = (id: string): string => {
  if (!REC_ID.test(id)) throw new Refused('That schedule is not known.')
  return `${RECURRING_PATH}/${id}`
}

export const fetchRecurring = async (): Promise<RecurringTask[]> => mapRecurring(await api.get<LiveRecurring[]>(RECURRING_PATH))

export async function createRecurring(body: RecurringBody): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.post<LiveRecurring>(RECURRING_PATH, body)])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** PUT {text, schedule}: other words or another time. The team stays: work for another team is another task. */
export async function changeRecurring(id: string, body: Pick<RecurringBody, 'text' | 'schedule'>): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.put<LiveRecurring>(recPath(id), { text: body.text, schedule: body.schedule })])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** PUT {enabled}: Pause, or Switch on (a schedule switched on again counts from now). */
export async function setRecurringEnabled(id: string, enabled: boolean): Promise<RecurringTask> {
  const [made] = mapRecurring([await api.put<LiveRecurring>(recPath(id), { enabled })])
  if (!made) throw new Refused('The app answered something unexpected. Reload Settings to see the standing tasks.')
  return made
}

/** POST /{id}/run: the owner's Run now. It starts a real team task (a busy team is a 409, never skipped quietly). */
export const runRecurringNow = async (id: string): Promise<RecurringRun> => mapRun(await api.post<LiveRun>(`${recPath(id)}/run`))

/** DELETE /{id}: the schedule and its history go; the tasks it made stay. */
export const removeRecurring = async (id: string): Promise<void> => {
  await api.del(recPath(id))
}

export async function fetchRecurringRuns(id: string, limit = 5): Promise<RecurringRun[]> {
  const rows = await api.get<LiveRun[]>(`${recPath(id)}/runs?limit=${limit}`)
  return (Array.isArray(rows) ? rows : []).filter(isObj).map(mapRun)
}
