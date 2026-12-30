/** Where a team's run is, in plain words. Pure: the state and the chat rows in, words out. */
import { questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import type { DepartmentWire } from '../../api/orgTeams'
import { WAITING_WORD } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'

export { WAITING_WORD }

export const isReady = (s: TeamState): boolean => /^Done/.test(s.outcome) && !s.paused && s.status !== 'running'
export const isFailed = (s: TeamState): boolean => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome))
export const isRunning = (s: TeamState): boolean => s.status === 'running'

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
