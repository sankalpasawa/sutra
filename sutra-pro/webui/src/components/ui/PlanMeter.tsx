/** PlanMeter — a provider's plan windows: one bar per usage window with its percent and reset time, and an "as of"
 *  line (the React port of the old plan_meter.js). A window with no figure draws no bar (an empty bar would be a
 *  claim of 0 %); a window whose reset has passed reads "reset" instead of a stale percent.
 *
 *  The pure helpers (severity, resetText, asOf) are exported for the tests. Thresholds are the old app's: warn from
 *  80 %, bad from 95 %. */
import type { ReactElement } from 'react'
import type { ConnectorQuota, QuotaWindow } from '../../api/settings'

export const WARN = 80
export const BAD = 95
const HOUR = 3_600_000
const DAY = 24 * HOUR
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type Severity = 'ok' | 'warn' | 'bad' | 'reset' | 'unknown'

const two = (n: number): string => (n < 10 ? '0' : '') + n
/** A figure that is absent is absent: null never reads as 0 %. */
export const percentOf = (used: number | null): number | null => (typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used * 100 : null)

export function severity(used: number | null): Severity {
  const pct = percentOf(used)
  if (pct === null) return 'unknown'
  return pct >= BAD ? 'bad' : pct >= WARN ? 'warn' : 'ok'
}

const timeOf = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`

/** "resets in 25 min", "resets in 1 h 10 min", "resets Fri 09:00", "resets 7 Nov 09:00"; "reset" once passed; '' when
 *  no reset time is known. `at` is epoch seconds. */
export function resetText(at: number | null, nowMs: number = Date.now()): string {
  if (at === null || !Number.isFinite(at) || !Number.isFinite(nowMs)) return ''
  const ms = at * 1000
  const d = ms - nowMs
  if (d <= 0) return 'reset'
  if (d < HOUR) return `resets in ${Math.max(1, Math.round(d / 60000))} min`
  if (d < DAY) {
    let h = Math.floor(d / HOUR)
    let m = Math.round((d - h * HOUR) / 60000)
    if (m === 60) {
      h += 1
      m = 0
    }
    return `resets in ${h} h${m ? ` ${m} min` : ''}`
  }
  const when = new Date(ms)
  if (d < 7 * DAY) return `resets ${DAYS[when.getDay()]} ${timeOf(when)}`
  return `resets ${when.getDate()} ${MONTHS[when.getMonth()]} ${timeOf(when)}`
}

/** "as of 14:05" (with the day when the snapshot is older than a day); '' without a seen time. */
export function asOf(seenAt: number | null, nowMs: number = Date.now()): string {
  if (seenAt === null || !Number.isFinite(seenAt) || seenAt <= 0) return ''
  const when = new Date(seenAt * 1000)
  const old = Number.isFinite(nowMs) && nowMs - seenAt * 1000 >= DAY
  return `as of ${old ? `${when.getDate()} ${MONTHS[when.getMonth()]} ` : ''}${timeOf(when)}`
}

function Window({ w, nowMs }: { w: QuotaWindow; nowMs: number }): ReactElement {
  const reset = resetText(w.resetsAt, nowMs)
  const passed = reset === 'reset'
  const pct = passed ? null : percentOf(w.used)
  const sev: Severity = passed ? 'reset' : severity(w.used)
  const shown = passed ? 'reset' : pct === null ? 'no figure' : `${Math.round(pct)}%`
  return (
    <div className="pmw" data-key={w.key} data-sev={sev}>
      <span className="pml">{w.label}</span>
      <span className="pmp">{shown}</span>
      {!passed && reset !== '' && <span className="pmr">{reset}</span>}
      {pct !== null && (
        <span className="pmbar" role="img" aria-label={`${w.label} at ${Math.round(pct)} percent`}>
          <i style={{ width: `${Math.min(100, Math.max(0, Math.round(pct)))}%` }} />
        </span>
      )}
    </div>
  )
}

/** The block: a row per window, then the "as of" line. Renders nothing when there is no window to draw. */
export function PlanMeter({ quota, nowMs = Date.now() }: { quota: ConnectorQuota | null; nowMs?: number }): ReactElement | null {
  if (!quota || quota.windows.length === 0) return null
  const seen = asOf(quota.seenAt, nowMs)
  return (
    <div className="pmeter" role="group" aria-label="Plan usage">
      {quota.windows.map((w) => (
        <Window key={w.key} w={w} nowMs={nowMs} />
      ))}
      {seen && <p className="pmasof">{seen}</p>}
    </div>
  )
}

/** Pure: the plan line ("Claude Max, you@example.com, counted against your plan"). */
export function planLine(quota: ConnectorQuota | null): string {
  if (!quota) return ''
  const billing = quota.billing === 'subscription' ? 'counted against your plan, not billed per call' : quota.billing === 'api_key' ? 'billed per call' : ''
  return [quota.planLabel, quota.account, billing].filter(Boolean).join(', ')
}
