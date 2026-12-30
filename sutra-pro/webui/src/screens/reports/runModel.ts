import type { ModelCall, PointState, RunDiagnostic, WorkflowRow } from '../../api/diagnostics'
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

export type Kind = 'build' | 'repair' | 'check' | 'plan' | 'talk' | 'app' | 'practice' | 'real'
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
  wall: number | null
  spans: Span[]
  /** Workflow id to the number of its builder, as the run page counts them. */
  builders: ReadonlyMap<string, number>
  /** The workflows that count: not one that a later one took the place of, and not one that an earlier run had finished. */
  flows: WorkflowRow[]
  /** What the repairs of a workflow took, where the record tells its calls apart: one call per try. */
  repairs: ReadonlyMap<string, { seconds: number; usd: number | null }>
  /** When it waited for you. */
  waits: Array<{ from: number; to: number }>
  /** When the program that it built ran by itself. No agent makes a call then, and it is no pause. */
  programs: Array<{ from: number; to: number; id: string; kind: 'practice' | 'real' }>
}

const callsOf = (d: RunDiagnostic, id: string): ModelCall[] => d.model_calls.filter((c) => c.fn === id)

/** How much of a stretch lies in one of `parts`; a moment that lies in two of them counts once. */
export function within(parts: ReadonlyArray<{ from: number; to: number }>, s: { from: number; to: number }): number {
  let [n, end] = [0, s.from]
  for (const p of [...parts].sort((a, b) => a.from - b.from)) {
    n += Math.max(0, Math.min(p.to, s.to) - Math.max(p.from, end))
    end = Math.max(end, p.to)
  }
  return n
}

/** Everything the pages of a report work with, read once from the record. */
export function readRun(d: RunDiagnostic): Run {
  const flows = d.workflows.filter((w) => w.status !== 'superseded' && !w.taken_over)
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
  const to = Math.max(last, at(d.run.ended) ?? from + (d.totals.wall_seconds ?? 0))
  const stretch = <T extends object>(w: { from: string; to: string }, more: T): Array<T & { from: number; to: number }> => {
    const [a, b] = [at(w.from), at(w.to)]
    return a === null || b === null ? [] : [{ from: a, to: b, ...more }]
  }
  const waits = (d.waits ?? []).flatMap((w) => stretch(w, {}))
  const programs = (d.program_runs ?? []).flatMap((p) => stretch(p, { id: p.workflow ?? '', kind: p.practice ? ('practice' as const) : ('real' as const) }))
  const hands = handsOf({ runId: d.run.run_id ?? '', live: [], calls: spans.map((s) => ({ id: s.call.n, fn: s.call.fn ?? '', step: 0, t: '', at: Math.floor(s.to), seconds: s.call.seconds ?? 0, usd: s.call.usd ?? 0 })) })
  return { d, from, to, wall: d.totals.wall_seconds ?? (spans.length ? to - from : null), spans, flows, repairs, builders: new Map([...hands].map(([id, h]) => [id, h.builder])), waits, programs }
}

/** A stretch of the run in which one kind of work went on; null is a time without any call. */
interface Stretch {
  from: number
  to: number
  kind: Kind | null
}
const FIRST: readonly Kind[] = ['build', 'repair', 'check', 'plan', 'talk', 'app', 'real', 'practice']
/** The run cut into stretches, so that no minute counts twice when several people work at once. */
export function stretches({ spans, programs, from, to }: Run): Stretch[] {
  const all = [...spans, ...programs]
  const edges = [...new Set([from, to, ...all.flatMap((s) => [s.from, s.to])])].filter((t) => t >= from && t <= to).sort((a, b) => a - b)
  const out: Stretch[] = []
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i]!, edges[i + 1]!]
    const now = new Set(all.filter((s) => s.from <= a && s.to >= b).map((s) => s.kind))
    const kind = FIRST.find((k) => now.has(k)) ?? null
    const had = out[out.length - 1]
    if (had && had.kind === kind) had.to = b
    else out.push({ from: a, to: b, kind })
  }
  return out
}

/** Where the time went: seconds by kind, and what is left of the run without a call. The parts add up to `wall`. */
export function timeOf(run: Run): { by: Record<Kind, number>; you: number | null; pause: number } {
  const by: Record<Kind, number> = { build: 0, repair: 0, check: 0, plan: 0, talk: 0, app: 0, practice: 0, real: 0 }
  for (const s of stretches(run)) if (s.kind) by[s.kind] += s.to - s.from
  const worked = Object.values(by).reduce((a, b) => a + b, 0)
  const rest = Math.max(0, (run.wall ?? run.to - run.from) - worked)
  const waited = run.d.totals.requester_wait_seconds
  const you = waited === null ? null : Math.min(waited, rest)
  return { by, you, pause: rest - (you ?? 0) }
}

/** The five steps of the run page and how long each took. A pause belongs to the step before it, the wait for you and the program's own run to none. */
export type StepKey = 'understood' | 'planned' | 'built' | 'checked' | 'handed'
export function stepTimes(run: Run): Record<StepKey, number | null> {
  const out: Record<StepKey, number | null> = { understood: null, planned: null, built: null, checked: null, handed: null }
  const all = stretches(run)
  const built = all.find((s) => s.kind === 'build' || s.kind === 'repair')?.from ?? Infinity
  let step: StepKey = 'understood'
  for (const s of all) {
    if (s.kind === 'practice' || s.kind === 'real') continue
    const length = s.to - s.from - (s.kind === null ? within(run.waits, s) : 0)
    if (s.kind === 'build' || s.kind === 'repair') step = 'built'
    else if (s.kind === 'check') step = 'checked'
    else if (s.kind === 'plan') step = s.from < built ? 'planned' : step === 'planned' ? 'built' : step
    else if (s.kind === 'talk') step = s.from < built ? (step === 'planned' ? 'planned' : 'understood') : 'handed'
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
/** How a point of the last check stands. */
export const stateOf = (p: { pass: boolean | null; state?: PointState | null }): PointState => p.state ?? (p.pass === null ? 'unchecked' : p.pass ? 'passed' : 'wrong')
/** The points of what you asked for that are not right, or that could not be checked. A point without a verdict was never looked at. */
export const pointsOf = (d: RunDiagnostic, state: 'wrong' | 'unchecked'): number => d.done_when.filter((p) => (p.state || p.pass !== null) && stateOf(p) === state).length
