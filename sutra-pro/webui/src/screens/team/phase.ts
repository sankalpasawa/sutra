/** Where a team's run is, in plain words. Pure: the state and the chat rows in, words out. */
import { questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { WAITING_WORD } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'

export { WAITING_WORD }

export const isReady = (s: TeamState): boolean => /^Done/.test(s.outcome) && !s.paused && s.status !== 'running'
export const isFailed = (s: TeamState): boolean => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome))
export const isRunning = (s: TeamState): boolean => s.status === 'running'

interface OpenQuestion {
  msg: string
  line: string
}

/** The open items of this team as `GET /api/needs-you` lists them (the rows whose `dept_id` is this team): a question held only
 *  there is one the run's own state does not carry. */
export type TeamAsks = ReadonlyArray<Pick<NeedsYouItem, 'messageId' | 'kind' | 'text'>>

/** The questions waiting on the owner: the paused run's own, else the last message when it is a pause from Identity, else the team's
 *  open items from `GET /api/needs-you` (a saved run never waits, so it ignores those). */
export function needsYou(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): OpenQuestion[] {
  const p = s.paused
  if (p) return p.questions.length ? p.questions.map((line) => ({ msg: p.msg, line })) : [{ msg: p.msg, line: p.label || 'Identity is waiting on your answer.' }]
  const last = [...chat].reverse().find((m) => m.who !== 'system')
  if (last && last.pause && last.who === 'identity') return [{ msg: last.id, line: (last.text || 'Identity is waiting on your answer.').replace(/\s+/g, ' ').trim() }]
  return s.saved ? [] : asks.map((a) => ({ msg: String(a.messageId), line: questionBody(a.text).replace(/\s+/g, ' ').trim() || 'Identity is waiting on your answer.' }))
}

/** A question is open for the owner (a saved run never waits). */
export const isAsking = (s: TeamState, chat: ChatRow[], asks: TeamAsks = []): boolean => needsYou(s, chat, asks).length > 0 && s.status !== 'running' && !s.saved

