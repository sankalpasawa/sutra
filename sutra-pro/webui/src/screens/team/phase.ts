/** Where a team's run is, in plain words. Pure: the state and the chat rows in, words out. */
import { questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import type { LimitNews } from '../../api/limits'
import type { DepartmentWire } from '../../api/orgTeams'
import { inLine } from '../../api/teamActions'
import { WAITING_WORD } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'

export { WAITING_WORD }

export const isReady = (s: TeamState): boolean => /^Done/.test(s.outcome) && !s.paused && s.status !== 'running'
export const isFailed = (s: TeamState): boolean => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome))
export const isRunning = (s: TeamState): boolean => s.status === 'running'

/** A request that the server took and whose run has written nothing yet: `turn` while it stands in line, `start` while its program begins. `recorded`: there is
 *  a run to look at, which can be the one before. */
export type Comes = 'turn' | 'start'
export function comesOf(dept: Pick<DepartmentWire, 'last_status' | 'live_task_id'>, recorded: boolean): Comes | null {
  if (inLine(dept)) return 'turn'
  return dept.last_status === 'starting' || (dept.last_status === 'running' && !recorded) ? 'start' : null
}

/** The questions whose answers go along when a run begins again (`ABOUT_WORK`, sutra_app/orchestrator/attempts.py). Money, a limit or a send was for that run alone. */
const ABOUT_WORK: readonly string[] = ['info', 'fact', 'question', 'charter_drop', 'conflict']
/** What a run that begins again takes along from the one before it. */
export function takenAlong(chat: readonly Pick<ChatRow, 'who' | 'asks'>[]): string {
  const talk = chat.filter((m) => m.who === 'user' || m.asks)
  return talk.some((m, i) => m.who === 'user' && ABOUT_WORK.includes(talk[i - 1]?.asks ?? '')) ? 'your request and your answers' : 'your request'
}

/** Its newest work was asked for and has not ended: its record can change at any moment. */
export const isOpen = (dept: Pick<DepartmentWire, 'last_status' | 'live_task_id'>): boolean => inLine(dept) || dept.last_status === 'starting' || dept.last_status === 'running'

/** The words over such a request. `held`: the limit that holds it back. */
export function comingWords(comes: Comes, dept: Pick<DepartmentWire, 'last_status' | 'project_id'>, again: boolean, held: LimitNews | null): { word: string; h1: string; sub: string } {
  if (comes === 'start') return again ? { word: 'Starting', h1: 'The team starts.', sub: 'It takes a few seconds.' } : { word: 'Starting', h1: 'Your request is with the team.', sub: 'The Chief of Staff reads it first.' }
  if (dept.last_status === 'blocked') return { word: 'Waits', h1: 'It waits for the work before it.', sub: `It begins by itself when that is done${dept.project_id ? ', in its project' : ''}.` }
  if (held?.plan) return { word: 'Waits', h1: 'It waits: a limit of your plan is near.', sub: 'It begins by itself when that has room again, or when you let it go on.' }
  if (held) return { word: 'Waits', h1: 'It waits: the limit of this month is used up.', sub: 'It begins by itself when you raise it, or in the new month.' }
  return { word: 'Waits', h1: 'It waits for its turn.', sub: 'It begins by itself as soon as there is room for it.' }
}

/** The open items of this team as `GET /api/needs-you` lists them (the rows whose `dept_id` is this team): what the server itself is waiting for. */
export type TeamAsks = ReadonlyArray<Pick<NeedsYouItem, 'text'>>

/** The state of a run whose task has ended. A program that was stopped or broke off while a question was open left the question in its record; the task knows
 *  that it is over, and then nobody waits for the answer. */
export function settled(s: TeamState, { last_status, live_task_id }: Pick<DepartmentWire, 'last_status' | 'live_task_id'>): TeamState {
  if (s.saved || isRunning(s) || live_task_id || (last_status !== 'stopped' && last_status !== 'crashed')) return s
  if (!s.paused && /^(Done|Stopped|Crashed)/.test(s.outcome)) return s
  return { ...s, paused: null, outcome: /^(Stopped|Crashed)/.test(s.outcome) ? s.outcome : last_status === 'crashed' ? 'Crashed' : 'Stopped' }
}

/** The question that waits for you, in its own words, '' when none does: the run's own, else the last thing the Chief of Staff said while the run is still
 *  open, else what the server lists for this team. A saved run never waits. */
export function questionOf(s: TeamState, chat: readonly ChatRow[], asks: TeamAsks): string {
  if (s.saved || isRunning(s)) return ''
  const p = s.paused, last = [...chat].reverse().find((m) => m.who !== 'system')
  const own = p ? p.questions[0] || p.msg || p.label : last?.pause && last.who === 'identity' && !isReady(s) && !isFailed(s) ? last.text : asks[0]?.text
  return own === undefined ? '' : questionBody(own) || 'The team waits for your answer.'
}

/** A question is open for the owner. */
export const isAsking = (s: TeamState, chat: readonly ChatRow[], asks: TeamAsks = []): boolean => questionOf(s, chat, asks) !== ''
