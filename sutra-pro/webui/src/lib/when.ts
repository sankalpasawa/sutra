import { several } from './words'

const two = (n: number): string => String(n).padStart(2, '0')
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** A number is a Unix time in seconds, as the server writes it. */
type At = string | number | Date | null | undefined
const moment = (at: At): Date | null => {
  if (at === null || at === undefined || at === '') return null
  const d = new Date(typeof at === 'number' ? at * 1000 : at)
  return Number.isNaN(d.getTime()) ? null : d
}

/** When a run began (Unix seconds), from its id "j2-20260512-140200", which the engine writes in UTC; null for an id of another shape. */
export function beganAt(runId: string): number | null {
  const m = /^j2-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(runId)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number]
  return Date.UTC(y, mo - 1, d, h, mi, s) / 1000
}

/** The clock time of a moment ("15:34"); '' when there is no moment. */
export function clock(at: At): string {
  const d = moment(at)
  return d ? `${two(d.getHours())}:${two(d.getMinutes())}` : ''
}

/** The same with its seconds: "15:34:05". */
export function clockSeconds(at: At): string {
  const d = moment(at)
  return d ? `${clock(d)}:${two(d.getSeconds())}` : ''
}

/** The date of a moment in full: "12 December", and with its year when that is another one ("12 December 2025"). */
export function longDate(at: At, now: Date = new Date()): string {
  const d = moment(at)
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}` : ''
}

/** The same with three letters for the month: "12 Dec", "12 Dec 2025". */
export const date = (at: At, now: Date = new Date()): string => longDate(at, now).replace(/[a-z]{3,}/i, (month) => month.slice(0, 3))

/** How many midnights lie between a moment and now: 1 for yesterday, -1 for tomorrow. */
function daysBack(d: Date, now: Date): number {
  const midnight = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  return Math.round((midnight(now) - midnight(d)) / 86_400_000)
}

/** The day of a moment: "today", "yesterday", "tomorrow", or its date. */
export function day(at: At, now: Date = new Date()): string {
  const d = moment(at)
  if (!d) return ''
  const back = daysBack(d, now)
  if (back === 0) return 'today'
  if (back === 1) return 'yesterday'
  if (back === -1) return 'tomorrow'
  return date(at, now)
}

/** As `day`, with the whole name of the month: "2 April". */
export function longDay(at: At, now: Date = new Date()): string {
  const d = day(at, now)
  return /^\d/.test(d) ? longDate(at, now) : d
}

/** The day of a moment of a run: as `day`, and the name of the day for the last week ("Sunday"). */
export function runDay(at: At, now: Date = new Date()): string {
  const d = moment(at)
  const back = d ? daysBack(d, now) : 0
  return back > 1 && back < 7 ? WEEKDAYS[d!.getDay()]! : day(at, now)
}

/** A day to come: "today", "tomorrow", "Friday" within a week, "1 June". */
export function soon(at: Date, now: Date = new Date()): string {
  const back = daysBack(at, now)
  return back === 0 || back === -1 ? day(at, now) : back < 0 && back > -7 ? WEEKDAYS[at.getDay()]! : `${at.getDate()} ${MONTHS[at.getMonth()]}`
}

const withClock = (d: string, at: At): string => (d === '' ? '' : d === 'today' ? clock(at) : `${d}, ${clock(at)}`)

/** A moment in a few words: "15:34" today, "yesterday, 15:34", "12 Dec, 15:34". */
export const when = (at: At, now: Date = new Date()): string => withClock(day(at, now), at)

/** The same for a moment of a run: "Sunday, 15:34" in the last week. */
export const runWhen = (at: At, now: Date = new Date()): string => withClock(runDay(at, now), at)

/** A length of time in a few words: "20 s", "4 min", "95 min", "2 h", "3 h 10 min", "3 days". Up to three hours the minutes are counted on. */
export function howLong(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60 || (m < 180 && m % 60)) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  return `${Math.floor(h / 24)} days`
}

/** How long something at work has lasted so far. The pages count on every half minute, so the first minute has no seconds: they would stand still. */
export const soFar = (seconds: number): string => (seconds < 60 ? 'under 1 min' : howLong(seconds))

/** The same inside a sentence: "6 minutes", "95 minutes", "2 hours", "3 days". */
export function lasting(seconds: number): string {
  const m = Math.floor(seconds / 60)
  if (m < 1) return 'less than a minute'
  if (m < 60 || (m < 180 && m % 60)) return several(m, 'minute')
  const h = Math.round(m / 60)
  return h < 48 ? several(h, 'hour') : several(Math.floor(h / 24), 'day')
}
