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

/** The chat box's placeholder follows the run (j2_ui.html sChat :1297): a question open, ready, working, else a plain prompt. A saved
 *  run has none of its own (its chat is the team's live one), so it keeps the chat's default. */
export function chatPlaceholder(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): string | undefined {
  if (s.saved) return undefined
  if (isAsking(s, chat, asks)) return 'Or type your answer here…'
  if (isReady(s)) return 'Ask for a change…'
  return s.status === 'running' ? 'Ask anything, or tell the team a change…' : 'Write a message…'      // D698: the box stays open while the team works
}
