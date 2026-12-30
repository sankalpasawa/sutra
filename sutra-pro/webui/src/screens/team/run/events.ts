import { questionBody, questionOptions } from '../../../api/attention'
import type { DepartmentWire } from '../../../api/orgTeams'
import type { ChatRow, TeamState } from '../../../api/teamRun'
import { addressed, plainMessage, receiver } from '../../../lib/addressed'
import { JOB, isJob } from '../../../lib/faces'
import type { FaceKind } from '../../../lib/faces'
import type { IconName } from '../../../components/ui/Icon'
import { decisionOption } from '../../project/decisionOptions'
import { beganAt } from '../../../lib/when'
import type { Nest, NestNode } from '../map/nest'
import { awaits, flowsIn } from '../map/nest'
import { PAUSE, endsOf, momentsOf } from './hands'
import type { Hand } from './hands'
import type { RunTab } from '../RunContext'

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
  /** It stands under All activity only. */
  inside: boolean
  /** What the agents told each other: All activity has it when you ask for it. */
  talk?: boolean
  /** Neither a person nor you: the run itself. */
  sign?: IconName
  /** Where more of it stands. */
  see?: { label: string; tab: RunTab }
}

export const event = (key: string, at: number, who: FaceKind | '', before: string, more: Partial<RunEvent> = {}): RunEvent => ({ key, at, who, before, flow: null, after: '', note: '', inside: false, ...more })
const short = (text: string): string => {
  const line = text.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim()
  return line.length <= 120 ? line : `${line.slice(0, line.lastIndexOf(' ', 118))}…`
}

/** The engine writes these lines itself, always in the same words. */
const RAN = /^Code ran (\d+) check\(s\) for (W-[\d.-]*\d) \(.*?\): (\d+) failed:/
const GAVE_UP = /^(W-[\d.-]*\d)\.a\S+(?:, \S+)* failed its checks on /
const STOPPED = /^Stopped: (.*)/s
const CHARTER = /^(?:@\w+ )*Charter valid\b/
const REGISTERED = /^(?:@\w+ )*Registered (W-.*?)\. Workflow agents:/s
/** What the Reviewer hands in at the end of a check of the whole: one row for each check. A row that begins with a number asks about one workflow. */
const REPORT = /^(?:@\w+ )*@Identity (?!A-\d)/
export const SIGNED_OUT = /not signed in|signed out|sign in again/i
/** An answer that is only the number of a choice. */
const NUMBER = /^\s*Option\s+(\d+)\s*\.?\s*$/i
export const APP_CLOSED = 'The app was closed while it ran.'
/** Two lines about one stop are written within this many seconds. */
const SAME_STOP = 60

/** What broke a run off, when it has a reason that means something to you; '' for all that only the program can read. */
export const brokeOff = (why: string): string => (/\bbudget reached/i.test(why) ? 'its budget was reached' : SIGNED_OUT.test(why) ? 'the account was signed out' : /can't reach the api|ENOTFOUND|ECONNREFUSED/i.test(why) ? 'the internet did not answer' : '')

function stopWords(why: string): string {
  const known = brokeOff(why)
  return known ? `The run stopped: ${known}.` : 'Something went wrong, and the run stopped.'
}

const ON_REQUEST = /^stopped on request/
/** Your last line (-1: none). Work that goes on after a stop begins with one, so what stands after it is about the last stop. */
const lastYours = (chat: readonly ChatRow[]): number => chat.reduce((at, m, i) => (m.who === 'user' ? i : at), -1)
/** The record ends with a stop that you asked for. The program that closes then can write an error of its own after it. */
export function endsWithYourStop(chat: readonly ChatRow[]): boolean {
  return chat.slice(lastYours(chat) + 1).some((m) => ON_REQUEST.test(STOPPED.exec(m.text)?.[1] ?? ''))
}

interface Facts {
  state: TeamState
  chat: readonly ChatRow[]
  nest: Nest | null
  hands: ReadonlyMap<string, Hand>
  /** The run is one team's part of a project: its first words came from the project's plan, not from you. */
  part?: boolean
  /** The server knows whether you stopped it, or closed the app over it. */
  dept?: Pick<DepartmentWire, 'last_status' | 'app_closed'>
}

/** What happened in the run, the newest first: what you wrote and answered, the plan, every workflow that was finished or failed, every check of the whole,
 *  every stop, and what the team wrote. Only what the record holds. */
export function eventsOf(run: Facts): RunEvent[] {
  if (beganAt(run.state.runId) === null) return []
  // of two in the same second the one that was written later stands first
  return [...worked(run), ...planned(run), ...checked(run), ...written(run)].reverse().sort((a, b) => b.at - a.at)
}

/** What the rows of the chat tell: yours, those of the functions, and the lines of the engine about failed checks and stops. */
function written({ state, chat, nest, hands, part, dept }: Facts): RunEvent[] {
  const out: RunEvent[] = []
  const at = momentsOf(state.runId, chat), calls = dated(state)
  let request = '', choices: string[] | null = null, stop: RunEvent | null = null, yours = false
  const last = lastYours(chat)
  for (const [i, m] of chat.entries()) {
    const t = at[i] ?? null
    if (t === null || !m.text) continue
    const key = `m${m.id}`
    if (m.who === 'user') {
      if (!request) out.push(...(part ? [] : [event(key, t, '', 'You sent the request.')]))
      else if (m.text === request) out.push(event(key, t, '', 'The run went on with your request.'))
      else out.push(event(key, t, '', choices ? 'You answered:' : 'You wrote:', { after: `“${short(choices?.[Number(NUMBER.exec(m.text)?.[1]) - 1] ?? m.text)}”` }))
      request ||= m.text
      choices = null
    } else if (isJob(m.who)) {
      const { to } = addressed(m.text), whom = receiver(to), talk = !m.toUser && !m.pause
      if (m.pause) choices = questionOptions(m.text).map((o) => decisionOption(o).label)
      out.push(event(key, t, m.who, `The ${JOB[m.who]} ${m.pause ? 'asked you' : whom ? `wrote to ${whom}` : 'wrote'}:`, { after: `“${short(plainMessage(questionBody(addressed(m.text).text)))}”`, inside: talk, talk }))
    } else if (m.who === 'system') {
      const [, run = '', ranIn = '', bad = ''] = RAN.exec(m.text) ?? []
      const n = nest?.byId.get(ranIn), lost = nest?.byId.get(GAVE_UP.exec(m.text)?.[1] ?? ''), why = STOPPED.exec(m.text)?.[1]
      if (n) {
        const again = calls.some((c) => c.fn === n.id && c.at > t) || state.live.some((l) => l.key === n.id), who = hands.get(n.id)?.builder
        out.push(event(key, t, 'audit', `The Reviewer ran the ${run} ${run === '1' ? 'check' : 'checks'} of`, { flow: n, after: `: ${Math.max(0, Number(run) - Number(bad))} passed, ${bad} failed.${again && who ? ` Builder ${who} works on it again.` : ''}` }))
      } else if (lost) out.push(event(key, t, 'adaptation', 'The Planner decides what comes next for', { flow: lost, after: ': its checks failed.' }))
      else if (why !== undefined) {
        const same = stop !== null && t - stop.at < SAME_STOP, ended = i > last && !state.saved
        if (same) out.splice(out.indexOf(stop!), 1)
        // your Stop breaks off what is under way, and a line of the record can name that as the reason
        yours = ON_REQUEST.test(why) || (same && yours) || (ended && dept?.last_status === 'stopped' && brokeOff(why) === '')
        out.push((stop = event(key, t, '', ended && dept?.app_closed ? APP_CLOSED : yours ? 'You stopped it.' : stopWords(why), { sign: 'stop' })))
      }
    }
  }
  return out
}

const workflows = (n: number): string => `${n} ${n === 1 ? 'workflow' : 'workflows'}`

/** The Charter and the plan. The engine writes one line for every lot of workflows that it takes from the Planner. The first round has ended when a builder
 *  begins: before that nobody can say that the plan is written, and each lot stands by itself. */
function planned({ state, chat, nest }: Facts): RunEvent[] {
  const at = momentsOf(state.runId, chat), calls = dated(state)
  const rows = (is: RegExp): Array<{ at: number; found: string }> => chat.flatMap((m, i) => (m.who === 'validator' && at[i] != null && is.test(m.text) ? [{ at: at[i]!, found: is.exec(m.text)![1] ?? '' }] : []))
  const out = rows(CHARTER).slice(0, 1).map((r) => event('charter', r.at, 'identity', 'The Charter is written.'))
  const lots = rows(REGISTERED).map((r) => ({ at: r.at, ids: [...r.found.matchAll(/(?:^|, )(W-[\d.-]*\d) /g)].map((m) => m[1]!) }))
  const first = calls.findIndex((c) => /^W-/.test(c.fn))
  if (first < 0 && !state.live.some((l) => /^W-/.test(l.key))) {
    lots.forEach(({ at, ids }, i) => ids.length && out.push(event(`lot${i}`, at, 'adaptation', i === 0 ? `Your request became ${workflows(ids.length)}.` : `The Planner added ${workflows(ids.length)}.`)))
    return out
  }
  const inPlan = new Set((nest ? flowsIn(nest.root) : []).filter((n) => (n.flow?.cycle ?? 1) === 1).map((n) => n.id))
  const end = lots.filter((l) => l.ids.some((id) => inPlan.has(id))).pop() ?? calls.slice(0, first < 0 ? undefined : first).filter((c) => c.fn === 'adaptation').pop()
  if (end && inPlan.size) out.push(event('plan', end.at, 'adaptation', 'The plan is written.', { note: workflows(inPlan.size) }))
  return out
}

/** Every check of the whole, with what came out. One check takes several calls, so its report counts; a record without reports has only the calls. */
function checked({ state, chat }: Facts): RunEvent[] {
  const at = momentsOf(state.runId, chat)
  const reports = chat.flatMap((m, i) => (m.who === 'audit' && at[i] != null && REPORT.test(m.text) ? [at[i]!] : []))
  const calls = dated(state).filter((c) => c.fn === 'audit').map((c) => c.at)
  const ends = reports.length ? reports : calls.filter((t, i) => !(calls[i + 1]! - t < PAUSE))
  return ends.map((t, i) => {
    const { open, of } = (reports.length === state.audits.length && state.audits[i]) || { open: 0, of: 0 }
    const came = of === 0 ? '' : open === 0 ? `: ${of === 1 ? 'the one thing you asked for is' : `all ${of} things you asked for are`} met` : `: ${open} of ${of} things ${open === 1 ? 'is' : 'are'} still open`
    return event(`c${i}`, t, 'audit', `The Reviewer checked the work${came}.`)
  })
}

/** What the calls of the builders tell: every workflow that was finished. */
function worked({ nest, hands }: Facts): RunEvent[] {
  const flows = nest ? flowsIn(nest.root).filter((n) => n.state !== 'off') : []
  const out: RunEvent[] = []
  for (const n of flows) {
    const h = hands.get(n.id)
    if (!h || h.to === null || (n.state !== 'done' && !awaits(n))) continue
    const checks = n.flow?.checks.passed ?? 0, fixes = nest!.byId.get(n.flow?.revises ?? '')
    out.push(event(`f${n.id}`, h.to, 'builder', `Builder ${h.builder} finished`, { no: h.builder, flow: n, after: fixes ? `, which fixes ${fixes.tag}.` : '.', note: [checks ? `${checks} ${checks === 1 ? 'check' : 'checks'} passed` : '', h.calls > 1 ? `at the ${nth(h.calls)} try` : ''].filter(Boolean).join(', ') }))
  }
  return out
}

export const nth = (n: number): string => ['', 'first', 'second', 'third'][n] ?? `${n}th`

/** The run's calls with their moment. */
export function dated(state: TeamState): Array<{ fn: string; at: number }> {
  return endsOf(state).flatMap((at, i) => (at === null ? [] : [{ fn: state.calls[i]!.fn, at }]))
}

/** When the run last did something (Unix seconds); null when its record has no times. */
export function lastMoment(state: TeamState, chat: readonly ChatRow[]): number | null {
  const said = momentsOf(state.runId, chat).filter((t): t is number => t !== null)
  const all = [...dated(state).map((c) => c.at), ...said]
  return all.length ? Math.max(...all) : beganAt(state.runId)
}
