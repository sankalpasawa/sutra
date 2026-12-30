/** Where a team's run is, in plain words. Pure: the state and the chat rows in, words out. */
import { questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { WAITING_WORD } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'
import { plain } from './persona'

export { WAITING_WORD }

/** Pause kinds that ask for an OK (real emails, more work credits) rather than an answer. */
export const APPROVE: readonly string[] = ['send_confirm', 'approval', 'ruling_budget']

export const isReady = (s: TeamState): boolean => /^Done/.test(s.outcome) && !s.paused && s.status !== 'running'
export const isFailed = (s: TeamState): boolean => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome))
export const isRunning = (s: TeamState): boolean => s.status === 'running'

/** 0 reading the request, 1 planning, 2 building, 3 checking, 4 ready. */
export function stage(s: TeamState): 0 | 1 | 2 | 3 | 4 {
  if (isReady(s)) return 4
  const n = s.step
  return n <= 1 ? 0 : n <= 5 ? 1 : n === 6 ? 2 : 3
}

export interface OpenQuestion {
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

/** The open question asks for an OK (an approval) rather than an answer: the paused run's kind, else the kind of the open items. */
export const isApproval = (s: TeamState, asks: TeamAsks = []): boolean => (s.paused ? APPROVE.includes(s.paused.kind) : asks.some((a) => a.kind !== 'question'))

/** A question is open for the owner (a saved run never waits). */
export const isAsking = (s: TeamState, chat: ChatRow[], asks: TeamAsks = []): boolean => needsYou(s, chat, asks).length > 0 && s.status !== 'running' && !s.saved

/** A length of time in a few plain words: "20 s", "4 min", "2 h 4 min". */
export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** "No agent has been active for 2 h 4 min" for a live run that has had nothing under way for `quietS` seconds (D611), else ''. */
export const quietFor = (quietS: number | null): string => (quietS === null ? '' : `No agent has been active for ${durationWords(quietS)}`)

/** What the run makes, in a noun: "design documents", "document", else the run's own output label. */
function noun(s: TeamState): string {
  return s.docset.length > 1 ? 'design documents' : s.doc ? 'document' : (s.outputLabel || 'project').toLowerCase()
}

/** One plain sentence for where the run is. */
export function phase(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): string {
  const what = noun(s)
  const open = needsYou(s, chat, asks)
  if (isFailed(s)) {
    if (s.error || /^Crashed/.test(s.outcome)) return 'Something went wrong. You can start over.'
    // D717 (R-64): a run that used its whole budget is not a failure of the work: say so, with what is built
    if (/^Stopped: budget reached/.test(s.outcome)) return 'The team used its whole budget and stopped. Continue from where it stopped to give it more.'
    return 'The team stopped here. You can start over.'
  }
  if (isReady(s)) {
    return s.docset.length > 1
      ? 'Your design documents are ready'
      : `Your ${what} is ready` + (/^Done with open items/.test(s.outcome) ? '. Some things were left as they are.' : '')
  }
  if (open.length) return s.saved ? 'Saved while it waited for you' : isApproval(s, asks) ? 'Waiting for your OK' : 'Waiting for your answer'
  if (s.status !== 'running') return s.saved ? 'Saved project' : 'Waiting for your message'
  if (s.quietS !== null) return `${WAITING_WORD}. ${quietFor(s.quietS)}` // D611: the run is live but nothing is active: never "Working"
  const doing = s.parts.find((p) => p.st === 'doing')
  const st = stage(s)
  if (st === 0) return 'Reading your request'
  if (st === 1) return 'Planning the work'
  if (st === 2) return doing ? `Building ${plain(doing.name).toLowerCase()}` : `Building your ${what}`
  return s.doc ? 'Checking the document' : 'Checking it on a phone and a laptop'
}

/** The chat box's placeholder follows the run (j2_ui.html sChat :1297): a question open, ready, working, else a plain prompt. A saved
 *  run has none of its own (its chat is the team's live one), so it keeps the chat's default. */
export function chatPlaceholder(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): string | undefined {
  if (s.saved) return undefined
  if (isAsking(s, chat, asks)) return 'Or type your answer here…'
  if (isReady(s)) return 'Ask for a change…'
  return s.status === 'running' ? 'Ask anything, or tell the team a change…' : 'Write a message…'      // D698: the box stays open while the team works
}
