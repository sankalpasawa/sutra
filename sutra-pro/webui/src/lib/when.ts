const two = (n: number): string => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const moment = (at: string | number | null | undefined): Date | null => {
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

/** The clock time of a moment ("15:34"). A number is a Unix time in seconds, as the server writes it; '' when there is no moment. */
export function clock(at: string | number | null | undefined): string {
  const d = moment(at)
  return d ? `${two(d.getHours())}:${two(d.getMinutes())}` : ''
}

/** The date of a moment: "12 Dec", and with its year when that is another one ("12 Dec 2025"). */
export function date(at: string | number | null | undefined, now: Date = new Date()): string {
  const d = moment(at)
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}` : ''
}

/** The day of a moment: "today", "yesterday", "tomorrow", or its date. */
export function day(at: string | number | null | undefined, now: Date = new Date()): string {
  const d = moment(at)
  if (!d) return ''
  const midnight = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const back = Math.round((midnight(now) - midnight(d)) / 86_400_000)
  if (back === 0) return 'today'
  if (back === 1) return 'yesterday'
  if (back === -1) return 'tomorrow'
  return date(at, now)
}

/** A moment in a few words: "15:34" today, "yesterday, 15:34", "12 Dec, 15:34". */
export function when(at: string | number | null | undefined, now: Date = new Date()): string {
  const d = day(at, now)
  return d === '' ? '' : d === 'today' ? clock(at) : `${d}, ${clock(at)}`
}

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
