import { money, purposeName } from '../../../api/logs'
import type { UsageReport, UsageSums } from '../../../api/logs'
import type { LimitsState, Spend } from '../../../api/limits'
import { faceOf, JOB } from '../../../lib/faces'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const two = (n: number): string => String(n).padStart(2, '0')
const keyOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

/** Pure: dollars as a sentence says them: "$400" for a whole number, "$131.70" for every other one. */
export const dollars = (n: number): string => (Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : n >= 0.01 ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : money(n))

/** Pure: a count of tokens in words: "38.2 million tokens", "640 thousand tokens", "812 tokens". */
export function tokenWords(n: number | null): string {
  if (n === null) return 'not known'
  const short = (x: number): string => x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 1 : 0 })
  return n >= 1_000_000 ? `${short(n / 1_000_000)} million tokens` : n >= 10_000 ? `${short(Math.round(n / 1000))} thousand tokens` : `${n.toLocaleString('en-US')} tokens`
}

/** Pure: the sentence of the page, from the month the limit counts. */
export function usageHead({ spend, guard }: LimitsState): { h1: string; sub: string } {
  const spent = money(spend.spent)
  return {
    h1: spend.limit === null ? `${spent} this month.` : `${spent} of ${dollars(spend.limit)} this month.`,
    sub: guard.holding
      ? 'Your plan is nearly used up, so new runs wait. You can let them go on below.'
      : spend.level === 'over'
        ? 'The limit is reached, so new work waits. Work that has begun may finish.'
        : 'What the calls would cost at API prices. With a plan you are not billed this.',
  }
}

/** Pure: where the month stands, and where it ends at this pace. A pace is said from the second day on. */
export function paceWords({ spent, day, days }: Pick<Spend, 'spent' | 'day' | 'days'>): string {
  const end = spent > 0 && day > 1 && day < days ? ` At this pace the month ends at about $${Math.round((spent / day) * days).toLocaleString('en-US')}.` : ''
  return `Today is day ${day} of ${days}.${end}`
}

export interface Column {
  key: string
  /** Under the column. */
  label: string
  /** The day or the month in full. */
  name: string
  usd: number | null
  calls: number
}
const DAY_MS = 86_400_000
const dateOf = (key: string): Date => new Date(`${key}T12:00:00`)
const dayName = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]}`

/** Pure: one column for each day of the period, also for a day with nothing. More than 31 days are drawn as months. */
export function columnsOf(report: Pick<UsageReport, 'fromDay' | 'toDay' | 'days'>): Column[] {
  const byDay = new Map(report.days.map((d) => [d.key, d]))
  const first = dateOf(report.fromDay)
  const length = Math.round((dateOf(report.toDay).getTime() - first.getTime()) / DAY_MS) + 1
  const days = Array.from({ length }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12))
  const cols = days.map((d) => {
    const at = byDay.get(keyOf(d))
    return { d, usd: at?.usd ?? null, calls: at?.calls ?? 0 }
  })
  if (cols.length <= 31) return cols.map(({ d, usd, calls }) => ({ key: keyOf(d), label: String(d.getDate()), name: dayName(d), usd, calls }))
  const months = new Map<string, Column>()
  for (const { d, usd, calls } of cols) {
    const key = keyOf(d).slice(0, 7)
    const m = months.get(key) ?? { key, label: MONTHS[d.getMonth()].slice(0, 3), name: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, usd: null, calls: 0 }
    months.set(key, { ...m, usd: usd === null ? m.usd : (m.usd ?? 0) + usd, calls: m.calls + calls })
  }
  return [...months.values()]
}

/** Pure: the lines behind the columns: from 0 in equal steps of 1, 2 or 5, at most five of them, the last one above the highest column. */
export function scaleOf(most: number): number[] {
  if (!(most > 0)) return [0, 1]
  const rough = most / 4
  const ten = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((x) => x * ten).find((x) => x >= rough) ?? 10 * ten
  return Array.from({ length: Math.ceil(most / step) + 1 }, (_, i) => Number((i * step).toPrecision(6)))
}

export type By = 'project' | 'agent' | 'work' | 'model'
export const BY: ReadonlyArray<{ value: By; label: string }> = [
  { value: 'project', label: 'by project' },
  { value: 'agent', label: 'by agent' },
  { value: 'work', label: 'by kind of work' },
  { value: 'model', label: 'by model' },
]
export interface Share {
  key: string
  name: string
  usd: number | null
  calls: number
  /** The names behind "4 others". */
  also?: string
}
const MODEL_WORDS: Record<string, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' }
/** Pure: a model id in short: "claude-opus-5-6" is "Opus 5.6". An id of another shape is shown as it is. */
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?$/.exec(id)
  return m && MODEL_WORDS[m[1]] ? `${MODEL_WORDS[m[1]]} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : (MODEL_WORDS[id] ?? (id || 'not said'))
}
/** Pure: a model among others: one that is only known by its family ("opus") says so, for it stands beside "Opus 5.6". */
export const versionName = (id: string): string => (MODEL_WORDS[id] ? `${MODEL_WORDS[id]}, version not known` : id ? modelName(id) : 'Model not known')
/** Pure: the agent of a call by the name the app gives it. A builder's call carries the number of its workflow. */
export function agentName(fn: string | null): string {
  if (!fn || fn === '(none)') return 'No agent of a team'
  const face = fn === 'reviewer' ? 'audit' : faceOf(fn)
  return face === 'builder' ? 'Builders' : face ? JOB[face] : fn.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

const SHOWN = 5
/** Pure: where the money went, the dearest first, and what is past the fifth in one line. */
export function sharesOf(report: UsageReport, by: By): Share[] {
  const all = new Map<string, Share>()
  const add = (key: string, name: string, s: UsageSums): void => {
    const was = all.get(key)
    all.set(key, { key, name, usd: s.usd === null ? (was?.usd ?? null) : (was?.usd ?? 0) + s.usd, calls: (was?.calls ?? 0) + s.calls })
  }
  if (by === 'project') report.teams.forEach((t) => add(t.key, t.key === '(none)' ? 'No project' : t.name, t))
  if (by === 'agent') report.functions.forEach((f) => add(agentName(f.fn), agentName(f.fn), f))
  if (by === 'work') report.purposes.forEach((p) => add(p.key, purposeName(p.key), p))
  if (by === 'model') report.models.forEach((m) => add(`${m.provider}/${m.key}`, versionName(m.key), m))
  const rows = [...all.values()].filter((r) => r.calls > 0).sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || b.calls - a.calls)
  if (rows.length <= SHOWN + 1) return rows
  const rest = rows.slice(SHOWN)
  const priced = rest.filter((r) => r.usd !== null)
  return [...rows.slice(0, SHOWN), { key: 'rest', name: `${rest.length} others`, usd: priced.length ? priced.reduce((n, r) => n + (r.usd ?? 0), 0) : null, calls: rest.reduce((n, r) => n + r.calls, 0), also: rest.map((r) => r.name).join(', ') }]
}
