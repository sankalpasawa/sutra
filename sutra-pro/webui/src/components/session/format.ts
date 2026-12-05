/** format.ts — the small words and numbers the session view prints. Pure. */

/** 1,234 -> "1.2k"; under 1,000 as is. A figure that rounds up to the next unit is written in that unit: 9,999 is "10k" and 999,999
 *  is "1.0m", never "10.0k" or "1000k". */
export function fmtCount(n: number | null): string {
  if (n === null) return ''
  if (n < 1000) return String(n)
  const tenthsOfK = Math.round(n / 100) // 1,234 -> 12 (1.2k)
  if (tenthsOfK < 100) return `${(tenthsOfK / 10).toFixed(1)}k`
  const k = Math.round(n / 1000)
  if (k < 1000) return `${k}k`
  const tenthsOfM = Math.round(n / 100_000)
  return tenthsOfM < 100 ? `${(tenthsOfM / 10).toFixed(1)}m` : `${Math.round(n / 1_000_000)}m`
}

/** 41_000 -> "41 s", 125_000 -> "2 m 5 s", 800 -> "<1 s", 1_200 -> "1.2 s". The seconds are rounded BEFORE they are split into
 *  minutes and hours, so a call of 59.6 s is "1 m", 119.7 s is "2 m" and 3,599.7 s is "1 h 0 m", never "60 s" or "59 m 60 s". */
export function fmtDuration(ms: number | null): string {
  if (ms === null) return ''
  if (ms < 1000) return '<1 s'
  const tenths = Math.round(ms / 100) // tenths of a second
  if (tenths < 100) return `${(tenths / 10).toFixed(1)} s`
  const total = Math.round(ms / 1000) // whole seconds, rounded once
  if (total < 60) return `${total} s`
  const m = Math.floor(total / 60)
  const rest = total - m * 60
  if (m < 60) return rest === 0 ? `${m} m` : `${m} m ${rest} s`
  const h = Math.floor(m / 60)
  return `${h} h ${m - h * 60} m`
}

/** The local time of an ISO stamp as HH:MM:SS; '' when it is not a date. */
export function fmtClock(ts: string | null | undefined): string {
  if (!ts) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

/** The local date and time of an ISO stamp ("Dec 1, 10:00"); '' when it is not a date. */
export function fmtStarted(ts: string | null | undefined): string {
  if (!ts) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return `${day}, ${fmtClock(ts).slice(0, 5)}`
}

/** A dollar figure from a recorded cost; '' for none. Never an estimate. */
export function fmtCost(usd: number | null): string {
  if (usd === null) return ''
  return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`
}

/** One word for a POSIX shell: as is when it holds only safe characters, else single-quoted (a quote inside it is closed, escaped and reopened). */
function shellWord(word: string): string {
  return /^[\w@%+=:,./~-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`
}

/** `cd <cwd> && claude --resume <uuid>`; a folder or an id with spaces, quotes, `;`, `$(` or any other shell character is single-quoted. */
export function resumeCommand(cwd: string, sessionId: string): string {
  return `cd ${shellWord(cwd)} && claude --resume ${shellWord(sessionId)}`
}

/** What a missing or unreadable time is called, wherever a time would have been drawn. */
export const TIME_UNKNOWN = 'time unknown'

/** The clock of a turn: HH:MM:SS, or `time unknown` when the record has no real time (never a blank). */
export function clockLabel(ts: string | null | undefined): string {
  return fmtClock(ts) || TIME_UNKNOWN
}

/** The header's first fact: `Started Dec 1, 10:00`, or `Start time unknown` when there is no real time (never `Started ` and nothing after it). */
export function startedLabel(ts: string | null | undefined): string {
  const when = fmtStarted(ts)
  return when === '' ? 'Start time unknown' : `Started ${when}`
}
