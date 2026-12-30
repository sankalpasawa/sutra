import { questionBody, questionOptions } from '../../../api/attention'
import type { ChatRow, TeamState } from '../../../api/teamRun'
import { addressed, plainMessage, receiver } from '../../../lib/addressed'
import { JOB, isJob } from '../../../lib/faces'
import type { FaceKind } from '../../../lib/faces'
import type { IconName } from '../../../components/ui/Icon'
import { decisionOption } from '../../project/decisionOptions'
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
  /** The team talked among itself: it stands under All activity only. */
  inside: boolean
  /** Neither a person nor you: the run itself. */
  sign?: IconName
}

export const event = (key: string, at: number, who: FaceKind | '', before: string, more: Partial<RunEvent> = {}): RunEvent => ({ key, at, who, before, flow: null, after: '', note: '', inside: false, ...more })
const short = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= 120 ? line : `${line.slice(0, line.lastIndexOf(' ', 118))}…`
}

/** The engine writes these lines itself, always in the same words. */
const RAN = /^Code ran (\d+) check\(s\) for (W-[\d.-]*\d) \(.*?\): (\d+) failed:/
const GAVE_UP = /^(W-[\d.-]*\d)\.a\S+(?:, \S+)* failed its checks on /
const STOPPED = /^Stopped: (.*)/s
export const SIGNED_OUT = /not signed in|signed out|sign in again/i
/** An answer that is only the number of a choice. */
const NUMBER = /^\s*Option\s+(\d+)\s*\.?\s*$/i
/** Two lines about one stop are written within this many seconds. */
const SAME_STOP = 60

function stopWords(why: string): string {
  if (/^stopped on request/.test(why)) return 'You stopped the run.'
  if (/^budget reached/.test(why)) return 'The run stopped: its budget is used.'
  return SIGNED_OUT.test(why) ? 'The run stopped: the account was signed out.' : 'Something went wrong, and the run stopped.'
}

interface Facts {
  state: TeamState
  chat: readonly ChatRow[]
  nest: Nest | null
  hands: ReadonlyMap<string, Hand>
  /** The run is one team's part of a project: its first words came from the project's plan, not from you. */
  part?: boolean
}

/** What happened in the run, the newest first: what you wrote and answered, the plan, every workflow that was finished or failed, every check of the whole,
 *  every stop, and what the team wrote. Only what the record holds. */
export function eventsOf(run: Facts): RunEvent[] {
  if (beganAt(run.state.runId) === null) return []
  // of two in the same second the one that was written later stands first
  return [...worked(run), ...written(run)].reverse().sort((a, b) => b.at - a.at)
}

/** What the rows of the chat tell: yours, those of the functions, and the lines of the engine about failed checks and stops. */
function written({ state, chat, nest, hands, part }: Facts): RunEvent[] {
  const out: RunEvent[] = []
  const at = dater(state.runId), calls = dated(state)
  let request = '', choices: string[] | null = null, stop: RunEvent | null = null
  for (const m of chat) {
    const t = at(m.t)
    if (t === null || !m.text) continue
    const key = `m${m.id}`
    if (m.who === 'user') {
      if (!request) out.push(...(part ? [] : [event(key, t, '', 'You sent the request.')]))
      else if (m.text === request) out.push(event(key, t, '', 'The run went on with your request.'))
      else out.push(event(key, t, '', choices ? 'You answered:' : 'You wrote:', { after: `“${short(choices?.[Number(NUMBER.exec(m.text)?.[1]) - 1] ?? m.text)}”` }))
      request ||= m.text
      choices = null
    } else if (isJob(m.who)) {
      const { to } = addressed(m.text), whom = receiver(to)
      if (m.pause) choices = questionOptions(m.text).map((o) => decisionOption(o).label)
      out.push(event(key, t, m.who, `The ${JOB[m.who]} ${m.pause ? 'asked you' : whom ? `wrote to ${whom}` : 'wrote'}:`, { after: `“${short(plainMessage(questionBody(addressed(m.text).text)))}”`, inside: !m.toUser && !m.pause }))
    } else if (m.who === 'system') {
      const [, run = '', ranIn = '', bad = ''] = RAN.exec(m.text) ?? []
      const n = nest?.byId.get(ranIn), lost = nest?.byId.get(GAVE_UP.exec(m.text)?.[1] ?? ''), why = STOPPED.exec(m.text)?.[1]
      if (n) {
        const again = calls.some((c) => c.fn === n.id && c.at > t) || state.live.some((l) => l.key === n.id), who = hands.get(n.id)?.builder
        out.push(event(key, t, 'audit', `The Reviewer ran the ${run} ${run === '1' ? 'check' : 'checks'} of`, { flow: n, after: `: ${Math.max(0, Number(run) - Number(bad))} passed, ${bad} failed.${again && who ? ` Builder ${who} works on it again.` : ''}` }))
      } else if (lost) out.push(event(key, t, 'adaptation', 'The Planner decides what comes next for', { flow: lost, after: ': its checks failed.' }))
      else if (why !== undefined) {
        if (stop && t - stop.at < SAME_STOP) out.splice(out.indexOf(stop), 1)
        out.push((stop = event(key, t, '', stopWords(why), { sign: 'stop' })))
      }
    }
  }
  return out
}

/** What the calls of the run tell: the plan, each check of the whole, and every workflow that was finished. */
function worked({ state, nest, hands }: Facts): RunEvent[] {
  const calls = dated(state)
  const flows = nest ? flowsIn(nest.root).filter((n) => n.state !== 'off') : []
  const out = calls.flatMap((c, i) => (c.fn === 'audit' ? [event(`c${i}`, c.at, 'audit', 'The Reviewer checked the work.')] : []))
  const first = calls.findIndex((c) => /^W-/.test(c.fn))
  const planned = calls.slice(0, first < 0 ? undefined : first).filter((c) => c.fn === 'adaptation').pop()
  const inPlan = flows.filter((n) => (n.flow?.cycle ?? 1) === 1).length
  if (planned && inPlan) out.push(event('plan', planned.at, 'adaptation', 'The plan is written.', { note: `${inPlan} ${inPlan === 1 ? 'workflow' : 'workflows'}` }))
  for (const n of flows) {
    const h = hands.get(n.id)
    if (!h || h.to === null || n.state !== 'done') continue
    const checks = n.flow?.checks.passed ?? 0, fixes = nest!.byId.get(n.flow?.revises ?? '')
    out.push(event(`f${n.id}`, h.to, 'builder', `Builder ${h.builder} finished`, { no: h.builder, flow: n, after: fixes ? `, which fixes ${fixes.tag}.` : '.', note: [checks ? `${checks} ${checks === 1 ? 'check' : 'checks'} passed` : '', h.calls > 1 ? `at the ${nth(h.calls)} try` : ''].filter(Boolean).join(', ') }))
  }
  return out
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

type Span = [from: number, to: number]
const joined = (spans: Span[], gap: number): Span[] => {
  const out: Span[] = []
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && from - last[1] < gap) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

/** The times at which the run was at work: a time in which nothing stands in its record for longer than a pause, and no call was open, is none. Null when the record has no times. */
export function workedSpans(state: TeamState, chat: readonly ChatRow[], working: boolean, now: number): Span[] | null {
  const start = beganAt(state.runId)
  if (start === null) return null
  const at = dater(state.runId), said = dater(state.runId)
  const spans: Span[] = [[start, start]]
  for (const c of state.calls) {
    const end = at(c.t)
    if (end !== null) spans.push([Math.max(start, end - c.seconds), end])
  }
  for (const m of chat) {
    const t = said(m.t)
    if (t !== null) spans.push([t, t])
  }
  if (working) {
    for (const l of state.live) spans.push([l.since, now])
    spans.push([now, now])
  }
  return joined(spans, PAUSE)
}

/** How long all of these times are together (seconds), what lies over each other counted once. */
export const secondsOf = (spans: readonly Span[]): number => joined(spans.map(([a, b]) => [a, b]), 0).reduce((sum, [from, to]) => sum + to - from, 0)

/** How long the run was at work (seconds), without the times it stood still. Null when the record has no times. */
export function workedSeconds(state: TeamState, chat: readonly ChatRow[], working: boolean, now: number): number | null {
  const spans = workedSpans(state, chat, working, now)
  return spans && secondsOf(spans)
}
