/** Where a team's run is, in plain words (ports j2_ui.html sPhase :1118, sTitle :1089, stage :1015, isReady/failed :1013-1014,
 *  needsYou :2038, sModel :1081, sPlanHTML :1323). Pure: the state and the chat rows in, words out. No names of agents, no ids. */
import type { ChatRow, StreamLine, StudioPart, TeamState } from '../../api/teamRun'
import { PERSONAS, plain } from './persona'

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

/** The questions waiting on the owner: the paused run's own, else the last message when it is a pause from Identity. */
export function needsYou(s: TeamState, chat: ChatRow[]): OpenQuestion[] {
  const p = s.paused
  if (p) return p.questions.length ? p.questions.map((line) => ({ msg: p.msg, line })) : [{ msg: p.msg, line: p.label || 'Identity is waiting on your answer.' }]
  const last = [...chat].reverse().find((m) => m.who !== 'system')
  return last && last.pause && last.who === 'identity' ? [{ msg: last.id, line: (last.text || 'Identity is waiting on your answer.').replace(/\s+/g, ' ').trim() }] : []
}

/** A question is open for the owner (a saved run never waits). */
export const isAsking = (s: TeamState, chat: ChatRow[]): boolean => needsYou(s, chat).length > 0 && s.status !== 'running' && !s.saved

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

/** One plain sentence for where the run is. */
export function phase(s: TeamState, chat: ChatRow[]): string {
  const what = noun(s)
  const open = needsYou(s, chat)
  if (isFailed(s)) return s.error || /^Crashed/.test(s.outcome) ? 'Something went wrong. You can start over.' : 'The team stopped here. You can start over.'
  if (isReady(s)) {
    return s.docset.length > 1
      ? 'Your design documents are ready'
      : `Your ${what} is ready` + (/^Done with open items/.test(s.outcome) ? '. Some things were left as they are.' : '')
  }
  if (open.length) return s.saved ? 'Saved while it waited for you' : APPROVE.includes(s.paused?.kind ?? '') ? 'Waiting for your OK' : 'Waiting for your answer'
  if (s.status !== 'running') return s.saved ? 'Saved project' : 'Waiting for your message'
  const doing = s.parts.find((p) => p.st === 'doing')
  const st = stage(s)
  if (st === 0) return 'Reading your request'
  if (st === 1) return 'Planning the work'
  if (st === 2) return doing ? `Building ${plain(doing.name).toLowerCase()}` : `Building your ${what}`
  return s.doc ? 'Checking the document' : 'Checking it on a phone and a laptop'
}

export type StatusTone = 'bad' | 'ask' | 'on' | 'done' | ''

/** The status dot: broken, waiting on you, working, finished, or quiet. */
export function statusTone(s: TeamState, chat: ChatRow[]): StatusTone {
  if (isFailed(s)) return 'bad'
  if (needsYou(s, chat).length && !s.saved) return 'ask'
  if (isRunning(s)) return 'on'
  return isReady(s) ? 'done' : ''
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
  if (p.st === 'doing') return p.fixing ? 'being fixed' : 'in progress'
  if (p.st === 'fix') return 'a fix is coming'
  if (p.st === 'bad') return "couldn't be made"
  return p.fixes ? `fixed ${p.fixes === 1 ? 'once' : `${p.fixes} times`}` : ''
}

/** The words a part's state has in a drawer header. */
export function partStateWords(p: StudioPart): string {
  return p.st === 'done' ? 'done' : p.st === 'doing' ? 'being made now' : p.st === 'ask' ? 'waits on your answer' : 'coming up'
}

/** Parts that turned done since `before` (null: first look, nothing is new). */
export function freshlyDone(before: ReadonlySet<string> | null, parts: StudioPart[]): StudioPart[] {
  if (!before) return []
  return parts.filter((p) => p.st === 'done' && !before.has(p.sec))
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

/** "Working" while the run runs, else "Worked for 12m": from the first and last line's clock times. */
export function workedWords(lines: TalkLine[], running: boolean): string {
  if (running) return 'Working'
  if (!lines.length) return ''
  const a = minutesOf(lines[0].t)
  const b = minutesOf(lines[lines.length - 1].t)
  const d = a === null || b === null ? null : (b - a + 1440) % 1440
  const took = d === null ? '' : d < 1 ? ' for under a minute' : d < 60 ? ` for ${d}m` : ` for ${Math.floor(d / 60)}h ${d % 60}m`
  return `Worked${took}`
}
