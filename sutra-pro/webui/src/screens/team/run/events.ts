import type { ChatRow, TeamState } from '../../../api/teamRun'
import { JOB, isJob } from '../../../lib/faces'
import type { FaceKind } from '../../../lib/faces'
import type { Nest, NestNode } from '../map/nest'
import { flowsIn } from '../map/nest'
import { PAUSE, beganAt, dater } from './hands'
import type { Hand } from './hands'

/** One thing that happened in a run, as a sentence. A workflow in it stands apart (`flow`), so that it can be drawn with its tag and opened. */
export interface RunEvent {
  key: string
  /** Unix seconds. */
  at: number
  /** Whose doing it was: a face, or '' for you. */
  who: FaceKind | ''
  no?: number
  /** The words before the workflow, and after it. */
  before: string
  flow: NestNode | null
  after: string
  /** A second, quieter line. */
  note: string
}

const event = (key: string, at: number, who: FaceKind | '', before: string, more: Partial<RunEvent> = {}): RunEvent => ({ key, at, who, before, flow: null, after: '', note: '', ...more })
const short = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= 120 ? line : `${line.slice(0, line.lastIndexOf(' ', 118))}…`
}

/** What happened in the run, the newest first: what its people wrote, the plan, and every workflow that was finished. Only what the record holds. */
export function eventsOf({ state, chat, nest, hands }: { state: TeamState; chat: readonly ChatRow[]; nest: Nest | null; hands: ReadonlyMap<string, Hand> }): RunEvent[] {
  const out: RunEvent[] = []
  const start = beganAt(state.runId)
  if (start === null) return out
  const at = dater(state.runId)
  let asked = false
  for (const m of chat) {
    const t = at(m.t)
    if (t === null || !m.text) continue
    if (m.who === 'user') {
      out.push(event(`m${m.id}`, t, '', asked ? 'You wrote:' : 'You sent the request.', asked ? { after: `“${short(m.text)}”` } : {}))
      asked = true
    } else if (isJob(m.who)) out.push(event(`m${m.id}`, t, m.who, m.pause ? `The ${JOB[m.who]} asked you:` : `The ${JOB[m.who]} wrote:`, { after: `“${short(m.text)}”` }))
  }
  const flows = nest ? flowsIn(nest.root).filter((n) => n.state !== 'off') : []
  const planned = dated(state).find((c) => c.fn === 'adaptation')
  if (planned && flows.length) out.push(event('plan', planned.at, 'adaptation', 'The plan was ready.', { note: `${flows.length} ${flows.length === 1 ? 'workflow' : 'workflows'}` }))
  for (const n of flows) {
    const h = hands.get(n.id)
    if (!h || h.to === null || n.state !== 'done') continue
    const checks = n.flow?.checks.passed ?? 0
    out.push(event(`f${n.id}`, h.to, 'builder', `Builder ${h.builder} finished`, { no: h.builder, flow: n, after: '.', note: [checks ? `${checks} ${checks === 1 ? 'check' : 'checks'} passed` : '', h.calls > 1 ? `at the ${nth(h.calls)} try` : ''].filter(Boolean).join(', ') }))
  }
  return out.sort((a, b) => b.at - a.at)
}

const nth = (n: number): string => ['', 'first', 'second', 'third'][n] ?? `${n}th`

/** The run's calls with their moment. */
export function dated(state: TeamState): Array<{ fn: string; at: number }> {
  const at = dater(state.runId)
  return state.calls.flatMap((c) => {
    const t = at(c.t)
    return t === null ? [] : [{ fn: c.fn, at: t }]
  })
}

/** When the run last did something (Unix seconds); null when its record has no times. */
export function lastMoment(state: TeamState, chat: readonly ChatRow[]): number | null {
  const at = dater(state.runId)
  const said = chat.map((m) => at(m.t)).filter((t): t is number => t !== null)
  const all = [...dated(state).map((c) => c.at), ...said]
  return all.length ? Math.max(...all) : beganAt(state.runId)
}

/** How long the run was at work (seconds), without the times it stood still: nothing in its record for longer than a pause, and no call open. Null when the record has no times. */
export function workedSeconds(state: TeamState, chat: readonly ChatRow[], working: boolean, now: number): number | null {
  const start = beganAt(state.runId)
  if (start === null) return null
  const at = dater(state.runId)
  const spans: Array<[number, number]> = [[start, start]]
  for (const c of state.calls) {
    const end = at(c.t)
    if (end !== null) spans.push([end - c.seconds, end])
  }
  const said = dater(state.runId)
  for (const m of chat) {
    const t = said(m.t)
    if (t !== null) spans.push([t, t])
  }
  if (working) {
    for (const l of state.live) spans.push([l.since, now])
    spans.push([now, now])
  }
  spans.sort((a, b) => a[0] - b[0])
  let seconds = 0
  let end = start
  for (const [from, to] of spans) {
    if (from > end && from - end < PAUSE) seconds += from - end
    if (to > end) seconds += to - Math.max(from, end)
    end = Math.max(end, to)
  }
  return seconds
}
