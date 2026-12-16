/** Where a team's run is, in plain words (ports j2_ui.html sPhase :1118, sTitle :1089, stage :1015, isReady/failed :1013-1014,
 *  needsYou :2038, sModel :1081, sPlanHTML :1323). Pure: the state and the chat rows in, words out. No names of agents, no ids. */
import { questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { WAITING_WORD } from '../../api/teamRun'
import type { ChatRow, StreamLine, StudioPart, TeamState } from '../../api/teamRun'
import { PERSONAS, plain } from './persona'
import { builtWords, doneFlag, FLAG_WORDS, isSettled, partsBuilt, settledCount } from './settled'

export { builtWords, isSettled, partsBuilt, settledCount }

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

/** What the run makes, in a noun: "design documents", "document", else the run's own output label. */
export function noun(s: TeamState): string {
  return s.docset.length > 1 ? 'design documents' : s.doc ? 'document' : (s.outputLabel || 'project').toLowerCase()
}

/** A short label from a long brief: its first sentence, at most 48 characters, cut at a word. A first word that is itself longer than
 *  that (no space to cut at) is cut hard at 47 characters. */
export function chipLabel(text: string): string {
  const t = text.split(/[:.]/)[0].trim()
  if (t.length <= 48) return t
  const at = t.lastIndexOf(' ', 46)
  return t.slice(0, at > 0 ? at : 47) + '…'
}

/** The page's title: the goal's site name, else a quoted name in the first request, else the request's first sentence. */
export function titleOf(s: TeamState, chat: ChatRow[]): string {
  const first = chat.find((m) => m.who === 'user')
  const text = first ? first.text : ''
  const q = text.match(/["“]([^"”]{2,40})["”]/)
  return s.siteName || (q ? `${q[1]} ${noun(s)}` : text ? chipLabel(text) : 'Your project')
}

/** A length of time in a few plain words: "20 s", "4 min", "2 h 4 min". */
export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** "No agent has been active for 2 h 4 min" for a live run that has had nothing under way for `quietS` seconds (D611), else ''. */
export const quietFor = (quietS: number | null): string => (quietS === null ? '' : `No agent has been active for ${durationWords(quietS)}`)
export const quietWords = (s: TeamState): string => quietFor(s.quietS)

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
  if (s.quietS !== null) return `${WAITING_WORD}. ${quietWords(s)}` // D611: the run is live but nothing is active: never "Working"
  const doing = s.parts.find((p) => p.st === 'doing')
  const st = stage(s)
  if (st === 0) return 'Reading your request'
  if (st === 1) return 'Planning the work'
  if (st === 2) return doing ? `Building ${plain(doing.name).toLowerCase()}` : `Building your ${what}`
  return s.doc ? 'Checking the document' : 'Checking it on a phone and a laptop'
}

/** The address text under the centre's tab strip (j2_ui.html sViews :1363): "how your project was made" once the run is ready or a
 *  saved one, else "your team, live". */
export const addressText = (s: TeamState): string => (isReady(s) || s.saved ? 'how your project was made' : 'your team, live')

/** What Asha's chat shows under the conversation (j2_ui.html sChat :1290-1292): the one sentence of where the run is, how many parts
 *  are built, and how far along the track is. */
export interface AshaProgress {
  sentence: string
  /** "3 of 11 parts built", or '' while the plan has no parts. */
  built: string
  pct: number
}
export function ashaProgress(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): AshaProgress {
  const pct = isReady(s) ? 100 : s.partsTotal ? 8 + (84 * settledCount(s)) / s.partsTotal : ([4, 8, 8, 8][stage(s)] ?? 8)
  return { sentence: phase(s, chat, asks), built: partsBuilt(s), pct: Math.round(pct) }
}

/** The chat box's placeholder follows the run (j2_ui.html sChat :1297): a question open, ready, working, else a plain prompt. A saved
 *  run has none of its own (its chat is the team's live one), so it keeps the chat's default. */
export function chatPlaceholder(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): string | undefined {
  if (s.saved) return undefined
  if (isAsking(s, chat, asks)) return 'Or type your answer here…'
  if (isReady(s)) return 'Ask for a change…'
  return s.status === 'running' ? 'Ask Asha anything, or tell the team a change…' : 'Write a message…'      // D698: the box stays open while the team works
}

/* ---- the plan ---- */

export const GROUP_NAMES: Record<string, string> = { prd: 'Product requirements', hld: 'High-level design', lld: 'Low-level design', site: 'Page' }
const GROUP_ORDER = ['prd', 'hld', 'lld', 'site']

export interface PlanGroup {
  /** null when the run has no design documents: one group, no heading. */
  key: string | null
  label: string
  parts: StudioPart[]
}

/** The parts, grouped by the document they belong to when the run makes design documents; empty groups are left out. */
export function planGroups(s: TeamState): PlanGroup[] {
  const parts = s.parts.map((p) => ({ ...p, name: plain(p.name) }))
  if (!s.docset.length) return parts.length ? [{ key: null, label: '', parts }] : []
  return GROUP_ORDER.map((k) => ({ key: k, label: GROUP_NAMES[k], parts: parts.filter((p) => p.doc === k) })).filter((g) => g.parts.length > 0)
}

/** The small note under a part's name in the plan rail. */
export function partNote(p: StudioPart): string {
  const flag = doneFlag(p)
  if (flag) return FLAG_WORDS[flag].tag
  if (p.st === 'doing') return p.fixing ? 'being fixed' : 'in progress'
  if (p.st === 'fix') return 'a fix is coming'
  if (p.st === 'bad') return "couldn't be made"
  return p.fixes ? `fixed ${p.fixes === 1 ? 'once' : `${p.fixes} times`}` : ''
}

/** The words a part's state has in a drawer header. */
export function partStateWords(p: StudioPart): string {
  const flag = doneFlag(p)
  if (flag) return FLAG_WORDS[flag].tag.toLowerCase()
  return p.st === 'done' ? 'done' : p.st === 'doing' ? 'being made now' : p.st === 'ask' ? 'waits on your answer' : 'coming up'
}

/** Parts that turned done since `before` (null: first look, nothing is new). A flagged part is not finished, so it is not announced as finished. */
export function freshlyDone(before: ReadonlySet<string> | null, parts: StudioPart[]): StudioPart[] {
  if (!before) return []
  return parts.filter((p) => isSettled(p) && !before.has(p.sec))
}

/** "Mira finished hero copy" (and "and 2 more"): the toast line for parts that just landed. */
export function finishedLine(fresh: StudioPart[]): string {
  if (!fresh.length) return ''
  const last = fresh[fresh.length - 1]
  return `${PERSONAS[last.person].name} finished ${plain(last.name).toLowerCase()}${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ''}`
}

/* ---- the team's stream: "Worked for 12m · 8 steps" ---- */

export interface TalkLine extends StreamLine {
  /** The person's name. */
  by: string
}

/** The stream as plain lines. Only the five people's lines count (no backstage roles); each follows a name, so its capital comes off. */
export function talk(s: TeamState): TalkLine[] {
  return s.stream
    .filter((x) => x.who !== '')
    .map((x) => ({ ...x, by: x.who ? PERSONAS[x.who].name : x.role, text: plain(x.text).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) }))
}

const minutesOf = (t: string): number | null => {
  const x = /^(\d\d?):(\d\d)/.exec(t || '')
  return x ? +x[1] * 60 + +x[2] : null
}

/** "Working" while the run runs ("Waiting" when it runs but nothing is active, D611), else "Worked for 12m": from the first and last line's clock times. */
export function workedWords(lines: TalkLine[], running: boolean, quietS: number | null = null): string {
  if (running) return quietS === null ? 'Working' : WAITING_WORD
  if (!lines.length) return ''
  const a = minutesOf(lines[0].t)
  const b = minutesOf(lines[lines.length - 1].t)
  const d = a === null || b === null ? null : (b - a + 1440) % 1440
  const took = d === null ? '' : d < 1 ? ' for under a minute' : d < 60 ? ` for ${d}m` : ` for ${Math.floor(d / 60)}h ${d % 60}m`
  return `Worked${took}`
}
