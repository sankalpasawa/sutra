/** What every page of Settings shares: how an answer is read, and the sentence of a refusal. Each page has its own file beside this one (models, connectors,
 *  workdir, limits, notices, recurring, notes, engineSettings).
 *
 *  The client keeps only the HTTP status of a refusal, not the server's sentence, so each write is checked in the page first with the server's own rules
 *  where they can be known, and a refusal is told by its status (`failureWords`). */
import { ApiError } from './client'

/** A refusal decided here, before any request (or after a fresh read): its message is the sentence the owner reads. */
export class Refused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Refused'
  }
}

const NO_ANSWER = 'Sutra Pro did not answer. Check that the app is still running, then try again.'
const NO_KEY = 'This window was opened without its access key, so nothing can be changed. Reload it from the app.'

/** The sentence for a failed read or write: a refusal of our own, else the call's own sentence for that HTTP status,
 *  else the fallback; a request that never got an answer says so. */
export function failureWords(err: unknown, fallback: string, byStatus: Partial<Record<number, string>> = {}): string {
  if (err instanceof Refused) return err.message
  if (err instanceof ApiError) {
    const own = byStatus[err.status]
    if (own) return own
    if (err.status === 401) return NO_KEY
    return fallback
  }
  return NO_ANSWER
}

export const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
/** One line: control characters and runs of white space become one space, the ends trimmed. */
export const clean = (v: unknown): string =>
  text(v)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** A time of day as the server writes it: 09:30. */
export const HM = /^([01]\d|2[0-3]):([0-5]\d)$/
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** The owner's date today, YYYY-MM-DD in this machine's time zone (the server's `local_today`). */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
