import { cardOptions, questionBody, raiseFromText } from '../../api/attention'
import type { HeadsUpRow, NeedsYouItem } from '../../api/attention'
import type { LimitNews } from '../../api/limits'
import type { Result } from '../../api/results'
import { splitQuestion } from '../../components/ask/splitQuestion'
import { agentOrgRoute, routeOfRef } from '../../lib/routes'
import { SIGNED_OUT } from '../team/run/events'

/** Work that came to its end: a row of the last day, or an older result. */
export interface Finished {
  taskId: string
  deptId: string
  deptName: string
  title: string
  at: string
  /** Something was left open. */
  withOpen: boolean
  /** The multi-team project it is a step of. */
  projectId: string | null
  result: Result | null
}

/** One line of the list. Its key stands in the address (`?open=`), so a notice and a link open the same thing. */
export type Entry =
  | { key: string; kind: 'ask'; item: NeedsYouItem }
  | { key: string; kind: 'limit'; news: LimitNews }
  | { key: string; kind: 'stopped' | 'quiet'; row: HeadsUpRow }
  | { key: string; kind: 'finished'; done: Finished }

export const askKey = (messageId: number): string => `q${messageId}`
export const taskKey = (taskId: string): string => `t${taskId}`
export const LIMIT_KEY = 'limit'

/** Who asks: the project, the plan that wants a permission, or the company for a change of its teams. */
export const askedBy = (i: NeedsYouItem): string => i.approval?.title || i.deptName || (i.kind === 'approval' ? 'Agent Org' : 'A project')

/** It asks for money: the card then offers an amount of your own as well. */
export const asksMoney = (i: NeedsYouItem): boolean => i.kind === 'question' && raiseFromText(i.text) !== null
/** The question before a run sends for real, in the engine's words ("W-3's real run sends outside Sutra. ... it would send 14 messages: 14 to parents@... (email)."). */
export const sendsOut = (i: NeedsYouItem): boolean => i.kind === 'question' && (/\bsends outside Sutra\b/.test(i.text) || /^\s*(?:May I s|S)end\b[^?\n]*\bnow\b[^?\n]*\?/m.test(i.text))
/** How many lines its list of receivers will have, as far as the question says it; no more than fit without scrolling. */
export function receivers(i: NeedsYouItem): number {
  const list = /\bwould send \d+ messages?: (.*)/.exec(i.text)?.[1]
  return Math.min(list ? list.split(/; (?=\d+ to )/).length : Number(/\b\d+\b/.exec(i.text)?.[0] ?? 1) || 1, 8)
}

/** How many answers its card has, each with a number. */
export const choices = (i: NeedsYouItem): number => cardOptions(i).length + (asksMoney(i) ? 1 : 0)

/** How a project went on after your answer to it (`decide`). */
const AFTER: Record<string, string> = {
  awaiting_approval: 'waits for another answer of yours.',
  stopped: 'is stopped.',
  failed: 'could not be finished.',
  done: 'is finished.',
  done_with_open_items: 'is finished, with something left open.',
}
/** What your answer came to, for the line under the headline. */
export function answered(i: NeedsYouItem, after: string): string {
  if (i.kind === 'approval') return 'Your answer is with the Chief of Staff.'
  return `Your answer is with the team. ${askedBy(i)} ${AFTER[after] ?? 'goes on.'}`
}

/** Where the thing that a question is about can be seen. */
export function askedAt(i: NeedsYouItem): string {
  if (i.approval) return routeOfRef({ projectId: i.approval.projectId })
  return i.deptId ? routeOfRef({ deptId: i.deptId }) : agentOrgRoute({ view: 'changes' })
}

/** One line that tells a question from the others: the question itself, or how a long text begins. */
export function askLine(i: NeedsYouItem): string {
  const { q, why } = splitQuestion(questionBody(i.text))
  return why && why.startsWith(questionBody(i.text)) ? why.split('\n')[0]!.slice(0, 200) : q
}

const APP_CLOSED = /^the app was closed/i
/** A project that ended because its question had no answer in time, in the words the server writes (nodes_store.py `GATE_REFUSED_…`). */
const UNANSWERED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^the computer went to sleep before you answered/i, 'the computer went to sleep before you answered'],
  [/^Sutra was closed before you answered/i, 'Sutra Pro was closed before you answered'],
  [/^not approved: the question ran out of time/i, 'nobody answered its question for a day'],
]
/** What was in the way of an answer to the whole project; undefined when it stopped for another reason. */
export const unanswered = (row: HeadsUpRow): string | undefined => UNANSWERED.find(([words]) => words.test(row.outcome))?.[1]

/** Why a run stopped, when its record has a reason that means something to you; '' when it has none. */
export function knownStop(row: HeadsUpRow): string {
  const missed = unanswered(row)
  if (missed) return `It was stopped: ${missed}`
  if (SIGNED_OUT.test(row.outcome)) return `It stopped: ${/codex/i.test(row.outcome) ? 'Codex' : 'Claude'} was signed out`
  return APP_CLOSED.test(row.outcome) || /when the app closed$/.test(row.text) ? 'It stopped: the app was closed' : ''
}
/** The same as a headline, with or without a reason. */
export const whyStopped = (row: HeadsUpRow): string => knownStop(row) || (row.status === 'crashed' ? 'Something went wrong, and it stopped' : 'It stopped before it was finished')

/** The finished work, newest first: the rows of the last day, then the older results. One request is one line, its newest result. */
export function finishedWork(heads: readonly HeadsUpRow[], results: readonly Result[]): Finished[] {
  const byTask = new Map(results.map((r) => [r.task, r]))
  const day = heads
    .filter((h) => h.kind === 'finished')
    .map((h): Finished => ({ taskId: h.taskId, deptId: h.deptId, deptName: h.deptName, title: byTask.get(h.taskId)?.title ?? h.title, at: h.at, withOpen: h.status === 'done_with_open_items', projectId: h.projectId, result: byTask.get(h.taskId) ?? null }))
  const seen = new Set(day.map((d) => d.taskId))
  const older = results.flatMap((r): Finished[] => {
    if (!r.finished || !r.task || seen.has(r.task)) return []
    seen.add(r.task)
    return [{ taskId: r.task, deptId: r.team, deptName: r.teamName, title: r.title, at: r.endedAt ?? '', withOpen: r.withOpen, projectId: null, result: r }]
  })
  return [...day, ...older].sort((a, b) => b.at.localeCompare(a.at))
}

/** The one that opens after `key`: the next in the list, else the first of the others; null when it was the only one. */
export function after(key: string, entries: readonly Entry[]): Entry | null {
  const at = entries.findIndex((e) => e.key === key)
  return entries[at + 1] ?? entries.find((e) => e.key !== key) ?? null
}
