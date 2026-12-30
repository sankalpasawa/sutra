/** Settings, Usage and limits: GET/PUT /api/limits, POST /api/limits/continue, sutra_app/orchestrator/api/limits.py. */
import { api } from './client'
import { clean, isObj, num } from './settings'

const LIMITS_PATH = '/api/limits'
export const MAX_LIMIT_USD = 100_000 // orchestrator/limits.py:57

export type SpendLevel = 'none' | 'ok' | 'warn' | 'over'
export type GuardLevel = 'none' | 'ok' | 'warn' | 'hold'
export interface Spend {
  limit: number | null
  spent: number
  /** spent / limit; null without a limit. */
  pct: number | null
  level: SpendLevel
  line: string
  unpricedCalls: number
  month: string
  /** Day 12 of 31, on the clock the month is counted by. */
  day: number
  days: number
}
export interface Guard {
  enabled: boolean
  /** The part of a plan window that may be used before new runs wait, in percent. */
  hold: number
  level: GuardLevel
  holding: boolean
  line: string
  /** the fullest window is running on a Continue. */
  continued: boolean
}
export interface LimitsState {
  spend: Spend
  guard: Guard
}

/** `Limits.state()` (orchestrator/limits.py:283): spend_status (:168) and guard_reading (:229). */
export interface LiveLimits {
  spend?: {
    limit?: number | null
    spent?: number
    pct?: number | null
    level?: string
    line?: string
    unpriced_calls?: number
    month?: string
    month_ends_at?: string
    day?: number
    days?: number
  }
  guard?: { enabled?: boolean; hold?: number; level?: string; holding?: boolean; top?: { continued?: boolean } | null; line?: string; windows?: unknown[] }
}

const SPEND_LEVELS: SpendLevel[] = ['none', 'ok', 'warn', 'over']
const GUARD_LEVELS: GuardLevel[] = ['none', 'ok', 'warn', 'hold']

export function mapLimits(raw: LiveLimits): LimitsState {
  const s = isObj(raw.spend) ? raw.spend : {}
  const g = isObj(raw.guard) ? raw.guard : {}
  const limit = num(s.limit)
  return {
    spend: {
      limit: limit && limit > 0 ? limit : null,
      spent: num(s.spent) ?? 0,
      pct: num(s.pct),
      level: (SPEND_LEVELS as string[]).includes(String(s.level)) ? (s.level as SpendLevel) : 'none',
      line: clean(s.line),
      unpricedCalls: Math.max(0, Math.floor(num(s.unpriced_calls) ?? 0)),
      month: clean(s.month),
      day: num(s.day) ?? 0,
      days: num(s.days) ?? 0,
    },
    guard: {
      enabled: g.enabled === true,
      hold: Math.round((num(g.hold) ?? 0) * 100),
      level: (GUARD_LEVELS as string[]).includes(String(g.level)) ? (g.level as GuardLevel) : 'none',
      holding: g.holding === true,
      line: clean(g.line),
      continued: isObj(g.top) && g.top.continued === true,
    },
  }
}

const BAD_AMOUNT = 'Write the dollars of a month, or leave it empty for no limit.'

/** Pure: what was typed → the monthly limit. "" clears it (null); "10", "12.50" and "$1,250" are dollars. 0 is refused: who writes it wants
 *  nothing spent, and the server takes a 0 as no limit. */
export function parseLimit(raw: string): { ok: boolean; value: number | null; error: string } {
  const t = clean(raw).replace(/^\$/, '').replace(/,/g, '')
  if (t === '') return { ok: true, value: null, error: '' }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, value: null, error: BAD_AMOUNT }
  const n = Number(t)
  if (n === 0) return { ok: false, value: null, error: BAD_AMOUNT }
  if (n > MAX_LIMIT_USD) return { ok: false, value: null, error: 'The most is $100,000.' }
  return { ok: true, value: n, error: '' }
}

/** Pure: what was typed → the part of a plan window in percent, null when it is none. */
export function parseHold(raw: string): number | null {
  const n = Number(clean(raw).replace(/%$/, '') || NaN)
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null
}

/** Pure: the plan-window guard in words (the server's own `line` carries the window and its reset). */
export function guardWords(g: Guard): string {
  if (g.level === 'none') return 'No plan window figure yet. The guard stays out of the way until a model has answered once.'
  if (g.level === 'ok') return 'The plan windows have room.'
  if (g.holding) return `${g.line}. New team runs wait. Press Continue to let them proceed until it resets.`
  if (g.level === 'hold' && g.continued) return `${g.line}. Continuing: work proceeds until that window resets.`
  if (g.level === 'hold' && !g.enabled) return `${g.line}. The guard is off, so nothing waits.`
  return `${g.line}.`
}

export const fetchLimits = async (): Promise<LimitsState> => mapLimits(await api.get<LiveLimits>(LIMITS_PATH))

/** PUT {monthly_usd}: null clears the limit. Raising it starts what waited for it (limits.py:7). */
export const saveMonthlyLimit = async (value: number | null): Promise<LimitsState> =>
  mapLimits(await api.put<LiveLimits>(LIMITS_PATH, { monthly_usd: value }))

export const saveGuard = async (enabled: boolean): Promise<LimitsState> =>
  mapLimits(await api.put<LiveLimits>(LIMITS_PATH, { guard_enabled: enabled }))

export const saveHold = async (percent: number): Promise<LimitsState> =>
  mapLimits(await api.put<LiveLimits>(LIMITS_PATH, { guard_hold: percent / 100 }))

/** POST /api/limits/continue: one Continue; work held by a plan window proceeds until that window resets. */
export const continueGuard = async (): Promise<LimitsState> => mapLimits(await api.post<LiveLimits>(`${LIMITS_PATH}/continue`))

/** What the limits have to say now. */
export interface LimitNews {
  /** New work waits. */
  waits: boolean
  /** It waits for the plan, and one press lets it go on (`continueGuard`). A month that is used up waits for a higher limit. */
  plan: boolean
  head: string
  line: string
  /** The same in one line, for the page where work is started. */
  start: string
}

/** Pure: the news of the limits, null while all is well. The month that is used up comes first: letting the plan go on would not help it. */
export function limitNews({ spend, guard }: LimitsState): LimitNews | null {
  const dollars = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`
  const used = `${dollars(spend.spent)} of ${dollars(spend.limit ?? 0)} are used this month`
  if (spend.level === 'over')
    return { waits: true, plan: false, head: 'The limit of this month is used up. New work waits.', line: `${used}. Raise the limit, or wait for the next month.`, start: `New work waits: ${used}.` }
  if (guard.holding) return { waits: true, plan: true, head: 'New runs wait for a limit.', line: `${guard.line}.`, start: `New work waits: ${guard.line}.` }
  if (guard.level === 'hold' || guard.level === 'warn') return { waits: false, plan: false, head: 'A limit is near.', line: `${guard.line}.`, start: '' }
  if (spend.level === 'warn') return { waits: false, plan: false, head: `${Math.floor((spend.pct ?? 0) * 100)} % of the limit of this month is used.`, line: `${used}. New work waits when it is used up.`, start: '' }
  return null
}

/** Pure: one short line for the Needs-you strip when a plan window is near or at its limit, '' otherwise. The guard's own
 *  `line` carries the window and its reset; `holding` means new team runs are waiting. */
export function needsYouLimitLine(limits: LimitsState | null): string {
  if (!limits) return ''
  const g = limits.guard
  if (g.holding) return `${g.line}. New team runs wait. Let them go on in Settings, Usage and limits.`
  if (g.level === 'hold' || g.level === 'warn') return `${g.line}.`
  const s = limits.spend
  if (s.level === 'over') return s.line
  return ''
}
