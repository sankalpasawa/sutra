/** format.ts — the small words and numbers the session view prints. Pure. */

/** 1,234 -> "1.2k"; under 1,000 as is. */
export function fmtCount(n: number | null): string {
  if (n === null) return ''
  if (n < 1000) return String(n)
  return n < 10_000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`
}

/** 41_000 -> "41 s", 125_000 -> "2 m 5 s", 800 -> "<1 s", 1_200 -> "1.2 s". */
export function fmtDuration(ms: number | null): string {
  if (ms === null) return ''
  if (ms < 1000) return '<1 s'
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)} s`
  if (s < 60) return `${Math.round(s)} s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s - m * 60)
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

/** `cd <cwd> && claude --resume <uuid>`; a folder with spaces or other shell characters is single-quoted. */
export function resumeCommand(cwd: string, sessionId: string): string {
  const safe = /^[\w@%+=:,./~-]+$/.test(cwd) ? cwd : `'${cwd.replace(/'/g, `'\\''`)}'`
  return `cd ${safe} && claude --resume ${sessionId}`
}
