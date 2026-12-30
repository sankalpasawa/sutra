import { JOBS, JOB } from '../../lib/faces'
import { PAUSE } from '../team/run/hands'
import { within } from './runModel'
import type { Run, Span } from './runModel'
import { isFlow, minutes, stepOf, tag, whoIs } from './words'
import type { Who } from './words'

export interface Bar {
  from: number
  to: number
  label: string
  kind: 'work' | 'repair' | 'you'
  calls: number
}
/** A stretch of a builder's lane in which it could not begin, and the workflow it waited for. */
export interface Idle {
  from: number
  to: number
  label: string
}
export interface Lane {
  key: string
  who: Who
  bars: Bar[]
  idle: Idle[]
}
/** The time line of a run. A long time without any call is cut out of it, so that the work stays readable. */
export interface Axis {
  /** Where a moment stands, in percent. */
  x: (t: number) => number
  ticks: Array<{ x: number; label: string }>
  cuts: Array<{ x: number; width: number; label: string }>
}

const CUT = 3.5
const TICKS = [15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14_400, 28_800, 86_400]

/** The times in which nothing went on and that are too long to draw: longer than ten minutes and than a fifth of the work. */
function gapsOf(run: Run): Array<{ from: number; to: number }> {
  const sorted = [...run.spans, ...run.programs].sort((a, b) => a.from - b.from)
  const gaps: Array<{ from: number; to: number }> = []
  let end = run.from
  for (const s of sorted) {
    if (s.from > end) gaps.push({ from: end, to: s.from })
    end = Math.max(end, s.to)
  }
  if (run.to > end) gaps.push({ from: end, to: run.to })
  const busy = run.to - run.from - gaps.reduce((n, g) => n + g.to - g.from, 0)
  return gaps.filter((g) => g.to - g.from > Math.max(600, busy / 5))
}

export function axisOf(run: Run): Axis {
  const cuts = gapsOf(run)
  const shown = Math.max(1, run.to - run.from - cuts.reduce((n, g) => n + g.to - g.from, 0))
  const scale = (100 - CUT * cuts.length) / shown
  /** Seconds of drawn time before `t`, and the width of the cuts before it. */
  const before = (t: number): { drawn: number; cut: number } => {
    let drawn = Math.min(Math.max(t, run.from), run.to) - run.from
    let cut = 0
    for (const g of cuts) {
      if (t <= g.from) break
      drawn -= Math.min(t, g.to) - g.from
      cut += t >= g.to ? CUT : (CUT * (t - g.from)) / (g.to - g.from)
    }
    return { drawn, cut }
  }
  const x = (t: number): number => {
    const b = before(t)
    return b.drawn * scale + b.cut
  }
  const step = TICKS.find((s) => shown / s <= 8) ?? 86_400
  const unit = step < 60 ? { s: 1, word: 's' } : shown < 10_800 ? { s: 60, word: 'min' } : { s: 3600, word: 'h' }
  const ticks: Axis['ticks'] = [{ x: 0, label: `0 ${unit.word}` }]
  for (let n = step; n <= shown * 0.985; n += step) {
    let t = run.from + n
    for (const g of cuts) if (t > g.from) t += g.to - g.from
    ticks.push({ x: x(t), label: String(Math.round((n / unit.s) * 10) / 10) })
  }
  const you = (g: { from: number; to: number }): boolean => within(run.waits, g) > (g.to - g.from) / 2
  return { x, ticks, cuts: cuts.map((g) => ({ x: x(g.from), width: CUT, label: `${minutes(g.to - g.from)} ${you(g) ? 'in which it waited for you' : 'without work'}` })) }
}

const SHORT = 0.02
export const PROGRAM = { practice: 'Practice run', real: 'Run with your real data' } as const
/** One lane for everyone who worked long enough to be seen; the names of the others come in `brief`. */
export function lanesOf(run: Run): { lanes: Lane[]; brief: string[] } {
  const names = new Map(run.d.workflows.map((w) => [w.id, w.name]))
  const wall = Math.max(1, run.wall ?? run.to - run.from)
  const lanes: Lane[] = []
  const brief: string[] = []
  const bars = (spans: Span[], gap: number, label: (s: Span) => string): Bar[] => {
    const out: Bar[] = []
    for (const s of [...spans].sort((a, b) => a.from - b.from)) {
      const kind = s.kind === 'repair' ? 'repair' : 'work'
      const last = out[out.length - 1]
      const said = label(s)
      if (last && last.label === said && last.kind === kind && s.from - last.to <= gap) Object.assign(last, { to: Math.max(last.to, s.to), calls: last.calls + 1 })
      else out.push({ from: s.from, to: s.to, label: said, kind, calls: 1 })
    }
    return out
  }
  if (run.waits.length > 0) lanes.push({ key: 'you', who: { name: 'You' }, idle: [], bars: run.waits.map((w) => ({ ...w, label: 'The run waited for you', kind: 'you' as const, calls: 0 })) })
  const job = (key: string): void => {
    const mine = run.spans.filter((s) => s.who === key)
    if (mine.length === 0) return
    const worked = mine.reduce((n, s) => n + s.to - s.from, 0)
    if (worked < wall * SHORT) brief.push(JOB[key as keyof typeof JOB])
    else lanes.push({ key, who: whoIs(key, run.builders), bars: bars(mine, 60, (s) => stepOf(s.call)), idle: [] })
  }
  JOBS.filter((k) => k !== 'audit').forEach(job)
  const numbers = [...new Set(run.spans.filter((s) => isFlow(s.who)).map((s) => run.builders.get(s.who) ?? 0))].sort((a, b) => a - b)
  for (const no of numbers) {
    const mine = run.spans.filter((s) => isFlow(s.who) && (run.builders.get(s.who) ?? 0) === no)
    const label = (s: Span): string => (s.kind === 'repair' ? `${tag(s.who)} put right` : `${tag(s.who)} ${names.get(s.who) ?? ''}`.trim())
    const drawn = bars(mine, PAUSE, label)
    lanes.push({ key: `builder-${no}`, who: { name: no ? `Builder ${no}` : 'Builder', face: 'builder', no: no || undefined }, bars: drawn, idle: idleOf(run, mine, drawn) })
  }
  if (run.programs.some((p) => p.to - p.from >= wall * SHORT)) lanes.push({ key: 'program', who: { name: 'The program' }, idle: [], bars: run.programs.map((p) => ({ from: p.from, to: p.to, label: PROGRAM[p.kind], kind: 'work' as const, calls: 0 })) })
  job('audit')
  return { lanes, brief }
}

/** When a builder had nothing to do because its next workflow needed another one first. */
function idleOf(run: Run, mine: Span[], drawn: Bar[]): Idle[] {
  const ends = (id: string): number => Math.max(...run.spans.filter((s) => s.who === id).map((s) => s.to), 0)
  const sorted = [...mine].sort((a, b) => a.from - b.from)
  return drawn.slice(1).flatMap((b, i): Idle[] => {
    const from = drawn[i]!.to
    const next = sorted.find((s) => s.from === b.from)
    const needs = run.d.workflows.find((w) => w.id === next?.who)?.dependencies ?? []
    const last = needs.filter((n) => ends(n) > from + 5 && ends(n) <= b.from + 5).sort((a, c) => ends(c) - ends(a))[0]
    return last ? [{ from, to: b.from, label: `waited for ${tag(last)}` }] : []
  })
}

/** How long each workflow stood ready to be built and waited, and for what. */
export function waitedFor(run: Run, id: string): { seconds: number; for: string } | null {
  const seconds = run.d.workflow_times[id]?.wait_before_start_s ?? 0
  if (seconds < 30) return null
  const start = Math.min(...run.spans.filter((s) => s.who === id).map((s) => s.from))
  const needs = (run.d.workflows.find((w) => w.id === id)?.dependencies ?? []).map((n) => ({ n, to: Math.max(0, ...run.spans.filter((s) => s.who === n).map((s) => s.to)) })).filter((x) => x.to > 0 && x.to <= start + 5)
  const last = needs.sort((a, b) => b.to - a.to)[0]
  return { seconds, for: last && start - last.to < seconds ? tag(last.n) : 'a free builder' }
}

/** How long at least two builders worked at the same moment, and how long any did. The record writes whole seconds, so two that follow each other
 *  can seem to touch: a second is no overlap. */
export function together(run: Run): { any: number; two: number; most: number } {
  const edges = run.spans.filter((s) => isFlow(s.who) && s.to - s.from > 1).flatMap((s) => [[s.from + 1, 1] as const, [s.to, -1] as const]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out = { any: 0, two: 0, most: 0 }
  let n = 0
  let last = 0
  for (const [t, d] of edges) {
    if (n > 0) out.any += t - last
    if (n > 1) out.two += t - last
    n += d
    out.most = Math.max(out.most, n)
    last = t
  }
  return out
}

/** How long each builder had nothing to do between its first and its last work of the building. */
export function idleBuilders(run: Run): Array<{ no: number; seconds: number }> {
  const built = run.spans.filter((s) => isFlow(s.who))
  if (built.length === 0) return []
  const from = Math.min(...built.map((s) => s.from))
  const to = Math.max(...built.map((s) => s.to))
  // while the run waited for you, stood still for long, or its program ran by itself, nobody had anything to do
  const off = within([...gapsOf(run), ...run.waits, ...run.programs], { from, to })
  const by = new Map<number, Span[]>()
  for (const s of built) {
    const no = run.builders.get(s.who)
    if (no) by.set(no, [...(by.get(no) ?? []), s])
  }
  return [...by].map(([no, mine]) => ({ no, seconds: Math.max(0, to - from - off - mine.reduce((n, s) => n + s.to - s.from, 0)) })).sort((a, b) => a.no - b.no)
}
