import type { CheckRun, ModelCall, RunDiagnostic } from '../../api/diagnostics'
import type { IconName } from '../../components/ui/Icon'
import type { State } from '../../components/ui/Mark'
import { plainMessage } from '../../lib/addressed'
import type { FlowNames } from '../../lib/addressed'
import { JOB, isJob } from '../../lib/faces'
import { listed, several } from '../../lib/words'
import { at } from './runModel'
import type { Run } from './runModel'
import { fileName, isFlow, stepOf, tag, took, whose } from './words'

export type Sort = 'message' | 'step' | 'call' | 'check' | 'file'
export interface RecordRow {
  no: number
  at: number | null
  /** Whose it is: a function, a workflow, 'you' or 'app'. */
  who: string
  text: string
  sort: Sort
  fault: boolean
  /** The whole text, a call, or a test: what the panel of the row shows. */
  whole?: string
  call?: ModelCall
  check?: CheckRun
}
export const SORT: Record<Sort, { icon: IconName; word: string }> = {
  message: { icon: 'msg', word: 'message' },
  step: { icon: 'right', word: 'step' },
  call: { icon: 'code', word: 'call' },
  check: { icon: 'check', word: 'test' },
  file: { icon: 'file', word: 'file' },
}
export const CHECKED = (pass: boolean | null): { mark: State; word: string } => (pass === null ? { mark: 'off', word: 'did not run' } : pass ? { mark: 'done', word: 'passed' } : { mark: 'bad', word: 'did not pass' })

export const flowNames = (d: RunDiagnostic): FlowNames => Object.fromEntries(d.workflows.map((w) => [w.id, w.name]))
/** "W3 Work out the pay". */
export const flowCalled = (id: string, names: FlowNames): string => [tag(id), names[id]].filter(Boolean).join(' ')
const line = (text: string): string => text.replace(/\s+/g, ' ').replace(/[*#`]+/g, '').trim()

/** The app's own lines name the parts of its engine: they are read with the names that the app gives the team. */
const ownWords = (text: string): string => text.replace(/\bJ2\.[a-h]:?\s*/g, '').replace(/\b(Identity|Adaptation|Coordination|Audit)\b/g, (name) => `the ${JOB[name.toLowerCase() as keyof typeof JOB]}`).replace(/^the /, 'The ')

type Event = RunDiagnostic['timeline'][number]
/** What an event says in words; null for the many that only say that someone goes on or rests. */
function eventText(e: Event, names: FlowNames, had: Map<string, string>): { text: string; fault?: boolean } | null {
  const who = e.who ?? ''
  if (e.kind === 'run.started') return { text: 'The run began' }
  if (e.kind === 'run.ended') return { text: `The run ended${e.detail ? `: ${line(e.detail)}` : ''}` }
  if (e.kind === 'node' && who === 'identity') {
    const again = had.get(who) === e.status
    had.set(who, e.status ?? '')
    return e.status === 'waiting_on_you' && !again ? { text: 'Asked you, and waited for your answer' } : null
  }
  // the state of a workflow is written twice, as the workflow's and as its builder's: the workflow's counts
  if (e.kind !== 'step' || !isFlow(who) || had.get(who) === e.status) return null
  had.set(who, e.status ?? '')
  const name = flowCalled(who, names)
  if (e.status === 'running') return { text: `Began ${name}` }
  if (e.status === 'filed') return { text: `Finished ${name}` }
  if (e.status === 'done_unchecked') return { text: `Finished ${name}, not checked yet` }
  return e.status === 'fault' ? { text: `${name} did not pass`, fault: true } : null
}

/** Everything the app wrote down about a run, in one list, the newest first, each with its number. */
export function recordOf(run: Run): RecordRow[] {
  const { d } = run
  const names = flowNames(d)
  const had = new Map<string, string>()
  const before = new Set(d.workflows.filter((w) => w.taken_over).map((w) => w.id))
  const rows: Array<Omit<RecordRow, 'no'>> = []
  const end: typeof rows = []
  for (const e of d.timeline) {
    if (e.kind === 'say') {
      const said = plainMessage(e.detail ?? '', names)
      const text = e.who === 'system' ? ownWords(said) : said
      if (text) rows.push({ at: at(e.at), who: whose(e.who), text: line(text), whole: text, sort: 'message', fault: false })
      continue
    }
    const said = before.has(e.who ?? '') ? null : eventText(e, names, had)
    if (said) (e.kind === 'run.ended' ? end : rows).push({ at: at(e.at), who: whose(e.who), text: said.text, sort: 'step', fault: said.fault ?? false })
  }
  for (const c of d.model_calls) {
    const what = isFlow(c.fn) ? flowCalled(c.fn, names) : stepOf(c)
    rows.push({ at: at(c.at), who: whose(c.fn), text: `${what}${c.seconds !== null ? `, ${took(c.seconds)}` : ''}${c.ok ? '' : ', did not finish'}`, sort: 'call', fault: !c.ok, call: c })
  }
  for (const c of d.check_runs ?? []) rows.push({ at: at(c.at), who: whose(c.workflow), text: `${tag(c.workflow)} ${CHECKED(c.pass).word}: ${c.check || 'a test without a name'}`, sort: 'check', fault: c.pass === false, check: c })
  for (const a of d.artifacts) if (a.time) rows.push({ at: at(a.time), who: whose(a.workflows[0] ?? null), text: `Made ${fileName(a)}${a.deliverable ? ', a result' : ''}`, sort: 'file', fault: false })
  // two things of the same second stay in the order they were written, and the end of the run is the last of them
  return [...rows, ...end]
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.at ?? 0) - (b.r.at ?? 0) || a.i - b.i)
    .map(({ r }, i) => ({ ...r, no: i + 1 }))
    .reverse()
}

/** How many events of the record have no line in the list: they only say that an agent goes on or rests. */
export const leftOut = (run: Run): number => run.d.timeline.length - recordOf(run).filter((r) => r.sort === 'message' || r.sort === 'step').length

/** The files that every run has, by what the server calls them. */
const FILES: Record<string, string> = { 'Events and model-call usage': 'What happened, step by step', 'Work items': 'The list of workflows', 'Run summary': 'The summary of the run', Timing: 'How long the steps took' }
/** What is written down of every call, by what the server calls it. The other things it looks for (reasons, hand-overs, turns) are not written of
 *  every agent, so a run without them has lost nothing. */
const OF_CALLS: Record<string, string> = { 'Start / end time': 'when they began and ended', 'Token split': 'how much was read and written', Cost: 'what they cost', 'Stable IDs': 'which step they belong to' }

/** What a run has as a rule and this one has not. What never took place is no hole: a check or a plan that a stopped run did not come to, an agent
 *  that made no call. */
export function holesOf(d: RunDiagnostic): Array<{ what: string; text: string }> {
  const ended = d.run.status.startsWith('done'), built = d.model_calls.some((c) => c.fn?.startsWith('W-'))
  const files = d.gaps.flatMap((g) => {
    if (!ended && (g.area === 'Final review' || (g.area === 'Work items' && !built))) return []
    if (g.area === 'Final review') return [{ what: 'The last check', text: 'It is not written down, so nobody can say that the result was checked.' }]
    return [FILES[g.area] ? { what: FILES[g.area]!, text: `Its file, ${g.source}, is not in the folder of the run.` } : { what: g.area, text: g.text }]
  })
  const calls = d.coverage.rows.flatMap((r) => {
    const lost = (cell: 'miss' | 'part'): string => listed(d.coverage.dimensions.filter((name, i) => r.cells[i] === cell && OF_CALLS[name]).map((name) => OF_CALLS[name]!))
    const job = r.comp.toLowerCase(), all = lost('miss'), some = lost('part')
    const text = [all && `Of its calls it is not written down ${all}.`, some && `Of some of its calls it is not written down ${some}.`].filter(Boolean).join(' ')
    return text ? [{ what: isJob(job) ? JOB[job] : 'Builders', text }] : []
  })
  return [...files, ...calls]
}

export type Show = 'all' | 'faults' | 'message' | 'call' | 'check' | 'file'
export const isShown = (r: RecordRow, show: Show): boolean => show === 'all' || (show === 'faults' ? r.fault : show === 'message' ? r.sort === 'message' || r.sort === 'step' : r.sort === show)

/** What the record does not hold, in words. */
export function missingWords(d: RunDiagnostic): string {
  if (d.timeline_total > d.timeline.length) return `Only the first ${d.timeline.length.toLocaleString('en-US')} of ${several(d.timeline_total, 'event')} are listed.`
  const holes = holesOf(d).length
  return holes === 0 ? 'None is missing.' : `${several(holes, 'thing')} ${holes === 1 ? 'is' : 'are'} not in the record.`
}
