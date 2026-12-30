import type { ModelCall, RunDiagnostic, WorkflowRow } from '../../api/diagnostics'
import { handsOf } from '../team/run/hands'
import { isFlow, whose } from './words'

/** Unix seconds of a moment of the record; null when it says none. */
export function at(iso: string | null | undefined): number | null {
  const t = iso ? new Date(iso).getTime() / 1000 : NaN
  return Number.isFinite(t) ? t : null
}
const two = (n: number): string => String(n).padStart(2, '0')
/** The clock time with its seconds: "08:05:12". */
export function clockS(t: number | null): string {
  if (t === null) return ''
  const d = new Date(t * 1000)
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}
export const total = (values: ReadonlyArray<number | null | undefined>): number | null => {
  const had = values.filter((v): v is number => typeof v === 'number')
  return had.length ? had.reduce((a, b) => a + b, 0) : null
}

export type Kind = 'build' | 'repair' | 'check' | 'plan' | 'talk' | 'app'
/** A call with the time it lay in and what it was for. */
export interface Span {
  call: ModelCall
  from: number
  to: number
  who: string
  kind: Kind
}
export interface Run {
  d: RunDiagnostic
  from: number
  to: number
  /** How long it ran, without the time that it stood still between a stop and a go on. */
  wall: number | null
  spans: Span[]
  /** Workflow id to the number of its builder, as the run page counts them. */
  builders: ReadonlyMap<string, number>
  /** The workflows that count: one that a later one took the place of is left out. */
  flows: WorkflowRow[]
  /** What the repairs of a workflow took, where the record tells its calls apart: one call per try. */
  repairs: ReadonlyMap<string, { seconds: number; usd: number | null }>
  /** When it waited for you, where the record says from when to when. */
  waits: Array<{ from: number; to: number }>
}

const callsOf = (d: RunDiagnostic, id: string): ModelCall[] => d.model_calls.filter((c) => c.fn === id)

function waitsOf(d: RunDiagnostic, end: number): Run['waits'] {
  const out: Run['waits'] = []
  let since: number | null = null
  for (const e of d.timeline) {
    if (e.kind !== 'node' || e.who !== 'identity') continue
    const t = at(e.at)
    if (t === null) continue
    if (e.status === 'waiting_on_you') since ??= t
    else if (since !== null) {
      out.push({ from: since, to: t })
      since = null
    }
  }
  if (since !== null) out.push({ from: since, to: end })
  const sum = out.reduce((n, w) => n + w.to - w.from, 0)
  const said = d.totals.requester_wait_seconds ?? 0
  // the two records sometimes tell different stories: then only the total is shown
  return said > 0 && Math.abs(sum - said) <= said * 0.1 + 2 ? out : []
}

/** Everything the pages of a report work with, read once from the record. */
export function readRun(d: RunDiagnostic): Run {
  const flows = d.workflows.filter((w) => w.status !== 'superseded')
  const repairs = new Map<string, { seconds: number; usd: number | null }>()
  const again = new Set<ModelCall>()
  for (const w of d.workflows) {
    const mine = callsOf(d, w.id)
    if ((w.tries ?? 1) < 2 || mine.length !== w.tries) continue
    const later = mine.slice(1)
    later.forEach((c) => again.add(c))
    repairs.set(w.id, { seconds: total(later.map((c) => c.seconds)) ?? 0, usd: total(later.map((c) => c.usd)) })
  }
  const kindOf = (c: ModelCall): Kind => {
    if (isFlow(c.fn)) return again.has(c) ? 'repair' : 'build'
    const who = whose(c.fn)
    return who === 'audit' ? 'check' : who === 'identity' ? 'talk' : who === 'app' ? 'app' : 'plan'
  }
  const spans = d.model_calls.flatMap((call): Span[] => {
    const to = at(call.at)
    return to === null ? [] : [{ call, from: to - (call.seconds ?? 0), to, who: whose(call.fn), kind: kindOf(call) }]
  })
  const from = at(d.run.started) ?? (spans.length ? Math.min(...spans.map((s) => s.from)) : (d.run.started_at ?? 0))
  const last = Math.max(from, ...spans.map((s) => s.to))
  const to = Math.max(last, at(d.run.ended) ?? last)
  const hands = handsOf({ runId: d.run.run_id ?? '', live: [], calls: spans.map((s) => ({ id: s.call.n, fn: s.call.fn ?? '', step: 0, t: clockS(s.to), seconds: s.call.seconds ?? 0, usd: s.call.usd ?? 0 })) })
  return { d, from, to, wall: d.totals.wall_seconds ?? (spans.length ? to - from : null), spans, flows, repairs, builders: new Map([...hands].map(([id, h]) => [id, h.builder])), waits: waitsOf(d, to) }
}

/** A stretch of the run in which one kind of work went on; null is a time without any call. */
interface Stretch {
  from: number
  to: number
  kind: Kind | null
}
const FIRST: readonly Kind[] = ['build', 'repair', 'check', 'plan', 'talk', 'app']
/** The run cut into stretches, so that no minute counts twice when several people work at once. */
export function stretches({ spans, from, to }: Run): Stretch[] {
  const edges = [...new Set([from, to, ...spans.flatMap((s) => [s.from, s.to])])].filter((t) => t >= from && t <= to).sort((a, b) => a - b)
  const out: Stretch[] = []
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i]!, edges[i + 1]!]
    const now = new Set(spans.filter((s) => s.from <= a && s.to >= b).map((s) => s.kind))
    const kind = FIRST.find((k) => now.has(k)) ?? null
    const had = out[out.length - 1]
    if (had && had.kind === kind) had.to = b
    else out.push({ from: a, to: b, kind })
  }
  return out
}

/** Where the time went: seconds by kind, and what is left of the run without a call. The parts add up to `wall`. */
export function timeOf(run: Run): { by: Record<Kind, number>; you: number | null; pause: number; still: number } {
  const by: Record<Kind, number> = { build: 0, repair: 0, check: 0, plan: 0, talk: 0, app: 0 }
  for (const s of stretches(run)) if (s.kind) by[s.kind] += s.to - s.from
  const worked = Object.values(by).reduce((a, b) => a + b, 0)
  const span = run.to - run.from
  const wall = run.wall ?? span
  const rest = Math.max(0, wall - worked)
  const waited = run.d.totals.requester_wait_seconds
  const you = waited === null ? null : Math.min(waited, rest)
  return { by, you, pause: rest - (you ?? 0), still: Math.max(0, span - wall) }
}

/** The five steps of the run page and how long each took. A pause belongs to the step before it, the wait for you to none. */
export type StepKey = 'understood' | 'planned' | 'built' | 'checked' | 'handed'
export function stepTimes(run: Run): Record<StepKey, number | null> {
  const out: Record<StepKey, number | null> = { understood: null, planned: null, built: null, checked: null, handed: null }
  const all = stretches(run)
  const built = all.find((s) => s.kind === 'build' || s.kind === 'repair')?.from ?? Infinity
  let step: StepKey = 'understood'
  let slack = Math.max(0, run.to - run.from - (run.wall ?? run.to - run.from)) + (run.d.totals.requester_wait_seconds ?? 0)
  for (const s of all) {
    let length = s.to - s.from
    if (s.kind === 'build' || s.kind === 'repair') step = 'built'
    else if (s.kind === 'check') step = 'checked'
    else if (s.kind === 'plan') step = s.from < built ? 'planned' : step === 'planned' ? 'built' : step
    else if (s.kind === 'talk') step = s.from < built ? (step === 'planned' ? 'planned' : 'understood') : 'handed'
    else if (s.kind === null && slack > 0 && length > 30) {
      const cut = Math.min(slack, length)
      slack -= cut
      length -= cut
    }
    out[step] = (out[step] ?? 0) + length
  }
  return out
}

export interface Part {
  key: string
  id?: string
  name: string
  calls: number
  usd: number | null
  seconds: number | null
  /** Who made the calls. */
  by: string[]
}
const TEAMWORK: ReadonlyArray<{ key: string; name: string; who: readonly string[] }> = [
  { key: 'planning', name: 'Planning', who: ['adaptation', 'priority', 'coordination'] },
  { key: 'checking', name: 'Checking', who: ['audit'] },
  { key: 'talking', name: 'Talking to you', who: ['identity'] },
  { key: 'app', name: 'Short summaries', who: ['app'] },
]
/** Every part of a run with what it cost: each workflow, then the work around them. The dearest first. */
export function partsOf(run: Run): Part[] {
  const part = (key: string, name: string, calls: ModelCall[], id?: string): Part => ({ key, id, name, calls: calls.length, usd: total(calls.map((c) => c.usd)), seconds: total(calls.map((c) => c.seconds)), by: [...new Set(calls.map((c) => whose(c.fn)))] })
  const flows = run.d.workflows.map((w) => part(w.id, w.name, callsOf(run.d, w.id), w.id))
  const rest = TEAMWORK.map((t) => part(t.key, t.name, run.d.model_calls.filter((c) => t.who.includes(whose(c.fn)))))
  return [...flows, ...rest].filter((p) => p.calls > 0).sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
}

/** The tests of all workflows as they stood at the end. */
export function testsOf(run: Run): { passed: number; ran: number; notRun: number } | null {
  const had = run.flows.flatMap((w) => w.tests ?? [])
  return had.length ? { passed: had.reduce((n, t) => n + t.passed, 0), ran: had.reduce((n, t) => n + t.passed + t.failed, 0), notRun: had.reduce((n, t) => n + t.not_run, 0) } : null
}
/** The workflows that a builder had, and those of them that were right at once. */
export function firstTry(run: Run): { passed: number; of: number } | null {
  const had = run.flows.filter((w) => w.tries)
  return had.length ? { passed: had.filter((w) => w.tries === 1 && w.status === 'done').length, of: had.length } : null
}
export const openItems = (d: RunDiagnostic): number => d.done_when.filter((x) => x.pass === false).length
