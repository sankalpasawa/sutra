/** The tab-title count and one desktop notice per new thing that needs the owner (old
 *  chat_attention.js, from the app's agNotify rules). Pure, DOM-free logic — the Notification API
 *  and localStorage are the browser's own and live in the hook. Ported faithfully, typed against the
 *  mapped Attention shapes (NeedsYouItem / HeadsUpRow), with the same rules:
 *    - the first update is not news (everything then is settled silently);
 *    - a key becomes due MIN_MS (20s) after it is first seen, so a question answered within seconds
 *      makes no noise;
 *    - a due key is announced only when the window is unfocused and permission is granted; a finished
 *      notice also needs the hourly cap; otherwise it settles silently;
 *    - in quiet hours a due key waits, and is announced when they end;
 *    - quiet hours and the hourly cap are the twin of sutra_app/ops/attention_prefs.
 */
import { api } from './client'
import type { HeadsUpRow, NeedsYouItem } from './attention'

export const MIN_MS = 20000
const HOUR_MS = 3600000
const PREFIX = /^\(\d+\)\s+/
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/

const clean = (v: unknown): string =>
  (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
const cut = (v: string, n: number): string => (v.length > n ? `${v.slice(0, n - 1)}…` : v)
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** One notice: a stable `key`, the title and body shown, and a `ref` the page opens on a click. */
export interface NotifyRef {
  kind: 'question' | 'approval' | 'node_approval' | 'problem' | 'finished'
  messageId?: number
  taskId?: string
}
export interface NotifyItem {
  key: string
  title: string
  body: string
  ref: NotifyRef
}

/** The tab title with a leading count (chat_attention.js titleFor). 0 gives the base back; an
 *  existing "(N) " is replaced, never stacked. */
export const baseOf = (title: string): string => String(title).replace(PREFIX, '')
export function titleFor(base: string, n: number): string {
  const plain = baseOf(base)
  const k = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  return k > 0 ? `(${k}) ${plain}` : plain
}

const isFinishedItem = (item: NotifyItem): boolean => /^f:/.test(String(item.key))

/** One entry per question/approval that needs the owner, per heads-up problem not marked seen, and
 *  — with {finished:true} — per finished heads-up row (chat_attention.js itemsOf). `seen` is the
 *  task ids the owner let be. */
export function itemsOf(
  needs: readonly NeedsYouItem[],
  heads: readonly HeadsUpRow[],
  seen: ReadonlySet<string>,
  opts?: { finished?: boolean },
): NotifyItem[] {
  const out: NotifyItem[] = []
  for (const n of needs) {
    if (!Number.isInteger(n.messageId)) continue
    const team = cut(clean(n.deptName), 80)
    const body =
      n.kind === 'approval'
        ? 'Sutra needs your approval for a change to the org chart'
        : team
          ? `${team} has a question for you`
          : 'A team has a question for you'
    out.push({ key: `q:${n.messageId}`, title: 'Sutra', body, ref: { kind: n.kind === 'approval' ? 'approval' : 'question', messageId: n.messageId } })
  }
  for (const h of heads) {
    if (h.kind !== 'problem' || !h.taskId || seen.has(h.taskId)) continue
    out.push({ key: `p:${h.taskId}`, title: 'Sutra', body: cut(clean(h.text), 200) || 'A team ran into a problem', ref: { kind: 'problem', taskId: h.taskId } })
  }
  if (opts?.finished === true) {
    for (const h of heads) {
      if (h.kind !== 'finished' || !h.taskId || seen.has(h.taskId)) continue
      out.push({ key: `f:${h.taskId}`, title: 'Sutra', body: cut(clean(h.text), 200) || 'A team finished its work', ref: { kind: 'finished', taskId: h.taskId } })
    }
  }
  return out
}

/* ---------------- quiet hours + hourly cap (twin of ops/attention_prefs) ---------------- */

const minutesOf = (hm: unknown): number | null => {
  const m = HM.exec(typeof hm === 'string' ? hm : '')
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export interface QuietWindow {
  start: string
  end: string
}

/** The window as stored, or null for anything that is not one (start === end included). */
export function cleanQuiet(value: unknown): QuietWindow | null {
  if (!isObj(value)) return null
  const start = value.start
  const end = value.end
  const s = minutesOf(start)
  const e = minutesOf(end)
  if (s === null || e === null || typeof start !== 'string' || typeof end !== 'string' || s === e) return null
  return { start, end }
}

/** Whether `at` falls inside the quiet window (inclusive start, exclusive end, wrapping midnight).
 *  `at` is a Date, "HH:MM", or minutes after midnight. No window is never quiet. */
export function windowActive(window: unknown, at: Date | string | number): boolean {
  const w = cleanQuiet(window)
  if (w === null) return false
  let minute: number | null
  if (at instanceof Date) minute = at.getHours() * 60 + at.getMinutes()
  else if (typeof at === 'string') minute = minutesOf(at)
  else minute = Number.isFinite(at) ? Math.floor(at) : null
  if (minute === null) return false
  const s = minutesOf(w.start) as number
  const e = minutesOf(w.end) as number
  return s < e ? minute >= s && minute < e : minute >= s || minute < e
}

/** How long the quiet window still holds from `at`, in ms; 0 when it is not quiet. */
export function quietLeft(window: unknown, at: Date): number {
  const w = cleanQuiet(window)
  if (w === null || !windowActive(w, at)) return 0
  const end = minutesOf(w.end) as number
  const until = new Date(at)
  until.setHours(Math.floor(end / 60), end % 60, 0, 0)
  if (until <= at) until.setDate(until.getDate() + 1)
  return until.getTime() - at.getTime()
}

/** A rolling hour: true while fewer than perHour finished-pings were sent in the last 60 minutes.
 *  An unknown rate (not a whole number) and 0 both say no — an unknown rate suppresses. */
export function nudgeAllowed(history: number[], nowMs: number, perHour: unknown): boolean {
  if (typeof perHour !== 'number' || !Number.isInteger(perHour) || perHour <= 0) return false
  const recent = (Array.isArray(history) ? history : []).filter((t) => Number.isFinite(t) && nowMs - t < HOUR_MS && nowMs - t >= 0)
  return recent.length < perHour
}

/** Whether the page should offer to turn notices on: something waits, the browser has not asked
 *  yet ("default"), and the owner did not say No. */
export const offer = (waits: boolean, permission: string, declined: boolean): boolean => waits && permission === 'default' && !declined

/* ---------------- the plan (pure) ---------------- */

export interface NotifyState {
  started: boolean
  seen: Record<string, number>
  settled: Record<string, boolean>
}
export interface NotifyEnv {
  now: number
  focused: boolean
  permission: string
  minMs?: number
  /** Nothing is announced for this many ms more: the quiet hours, or 1 while the owner's choices are not read. */
  holdMs?: number
  nudgesPerHour?: number | null
  history?: number[]
}
export interface NotifyPlan {
  state: NotifyState
  notify: NotifyItem[]
  wakeIn: number | null
  history: number[]
}

/** Decide, for the current items, what to announce now and when to wake next (chat_attention.js plan). */
export function plan(prev: NotifyState | null, items: NotifyItem[], env: NotifyEnv): NotifyPlan {
  const now = Number.isFinite(env.now) ? env.now : 0
  const minMs = Number.isFinite(env.minMs) && (env.minMs as number) >= 0 ? (env.minMs as number) : MIN_MS
  const s: NotifyState = prev && prev.started === true ? prev : { started: false, seen: {}, settled: {} }
  const seen: Record<string, number> = {}
  const settled: Record<string, boolean> = {}
  const notify: NotifyItem[] = []
  const history = (Array.isArray(env.history) ? env.history : []).filter((t) => Number.isFinite(t) && now - t < HOUR_MS && now - t >= 0)
  let wakeIn: number | null = null
  for (const item of Array.isArray(items) ? items : []) {
    if (!isObj(item) || String(item.key) === '') continue
    const k = item.key
    if (!s.started) {
      seen[k] = now
      settled[k] = true
      continue
    }
    seen[k] = Object.prototype.hasOwnProperty.call(s.seen, k) ? s.seen[k] : now
    if (Object.prototype.hasOwnProperty.call(s.settled, k)) {
      settled[k] = true
      continue
    }
    const due = seen[k] + minMs
    if (now < due) {
      wakeIn = wakeIn === null ? due - now : Math.min(wakeIn, due - now)
      continue
    }
    if (env.permission === 'granted' && env.holdMs) {
      wakeIn = wakeIn === null ? env.holdMs : Math.min(wakeIn, env.holdMs)
      continue
    }
    settled[k] = true
    if (env.focused || env.permission !== 'granted') continue
    if (!isFinishedItem(item)) notify.push(item)
    else if (nudgeAllowed(history, now, env.nudgesPerHour)) {
      notify.push(item)
      history.push(now)
    }
  }
  return { state: { started: true, seen, settled }, notify, wakeIn, history }
}

/* ---------------- the owner's quiet hours + hourly cap (read) ---------------- */

/** The notice preferences (sutra_app/ops/attention_api.py:3):
 *    GET /api/ops/attention -> {quiet_hours: {start, end} | null, nudges_per_hour, ...}
 *  The window is cleaned here (an invalid one is null → never quiet); `nudges_per_hour` must be a
 *  whole number, else it is left unknown (finished pings suppressed). Read → no token needed. */
export async function fetchNotifyPrefs(): Promise<{ quiet: QuietWindow | null; nudges: number | null }> {
  const got = await api.get<{ quiet_hours?: unknown; nudges_per_hour?: unknown }>('/api/ops/attention')
  const nudges = typeof got.nudges_per_hour === 'number' && Number.isInteger(got.nudges_per_hour) ? got.nudges_per_hour : null
  return { quiet: cleanQuiet(got.quiet_hours), nudges }
}
