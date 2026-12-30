import { EVERY } from '../../../api/recurring'
import type { LiveSchedule, RecurringBody, RecurringDraft, RecurringRun, RecurringTask } from '../../../api/recurring'
import type { State } from '../../../components/ui/Mark'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Monday is 0, as the server counts. */
export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const two = (n: number): string => String(n).padStart(2, '0')
const dateOf = (iso: string): Date | null => {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms) : null
}

/** Pure: a moment to come: "today, 18:00", "tomorrow, 09:00", "Friday, 09:00", "1 June, 07:00". */
export function comingWords(at: Date, now: Date = new Date()): string {
  const midnight = (x: Date): number => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 && days < 7 ? DAYS[at.getDay()] : `${at.getDate()} ${MONTHS[at.getMonth()]}`
  return `${day}, ${two(at.getHours())}:${two(at.getMinutes())}`
}

/** Pure: a moment to come with its date, for the one time it is said on its own: "Monday, 18 May, 08:00". */
export const dateWords = (at: Date): string => `${DAYS[at.getDay()]}, ${at.getDate()} ${MONTHS[at.getMonth()]}, ${two(at.getHours())}:${two(at.getMinutes())}`

/** Pure: a day of the month: "the 1st", "the 22nd". */
export const dayOfMonth = (n: number): string => `the ${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

/** Pure: how often, in words. The server's own sentence is used when it did not send the schedule itself. */
export function oftenWords(s: LiveSchedule | null, human: string): string {
  if (!s) return human.replace(' (local)', '').replace(/^E/, 'e')
  const at = `${two(s.hour ?? 0)}:${two(s.minute ?? 0)}`
  if (s.every === 'hour') return s.minute ? `every hour, ${s.minute} minutes past` : 'every hour'
  if (s.every === 'week') return `every ${WEEK[s.weekday ?? 0]} at ${at}`
  if (s.every === 'month') return `every month on ${dayOfMonth(s.day ?? 1)} at ${at}`
  return `${s.every === 'day' ? 'every day' : 'every weekday'} at ${at}`
}

const RESULT: Record<RecurringRun['result'], string> = {
  skipped: 'the last time was left out',
  working: 'at work now',
  held: 'waits for a limit',
  waiting: 'waits for your answer',
  done: 'the last time went well',
  open_items: 'the last time left something open',
  crashed: 'the last time ended with a problem',
  stopped: 'the last time was stopped',
}

export interface TaskWords {
  mark: State
  next: string
  last: string
}
/** Pure: one recurring task as its row says it. */
export function taskWords(t: RecurringTask, now: Date = new Date()): TaskWords {
  const due = dateOf(t.nextDueAt)
  const last = t.lastRun ? (t.lastRun.result === 'skipped' && t.lastRun.reason ? `left out the last time: ${t.lastRun.reason}` : RESULT[t.lastRun.result]) : 'the first time by itself'
  if (!t.enabled) return { mark: 'stop', next: 'paused', last: t.pausedReason || last }
  const next = due ? comingWords(due, now) : 'not known'
  if (t.lastRun?.result === 'working') return { mark: 'live', next, last }
  if (t.waitsForYou) return { mark: 'ask', next: `${next}, after your answer`, last }
  if (t.lastRun?.result === 'held') return { mark: 'ask', next, last }
  if (t.lastRun?.result === 'crashed') return { mark: 'bad', next, last }
  return { mark: 'next', next, last }
}

/** Pure: the one sentence of the page. */
export function recurringHead(tasks: RecurringTask[], now: Date = new Date()): { h1: string; sub: string } {
  if (tasks.length === 0) return { h1: 'Nothing starts by itself.', sub: 'Work that comes back each day, each week or each month can. You say what, for which team, and when.' }
  const on = tasks.filter((t) => t.enabled)
  const paused = tasks.length - on.length
  // a team that waits for an answer takes no work: the time comes and is left out
  const free = on.filter((t) => !t.waitsForYou)
  const waits = on.length - free.length
  const more = [waits > 0 ? `${waits === 1 ? 'one waits' : `${waits} wait`} for your answer` : '', paused > 0 && on.length > 0 ? `${paused === 1 ? 'one is' : `${paused} are`} paused` : ''].filter(Boolean).join(', and ')
  const next = free.map((t) => dateOf(t.nextDueAt)).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0]
  const h1 = !on.length ? 'Everything is paused.' : next ? `The next work starts by itself ${startWords(next, now)}.` : free.length ? 'Work starts by itself.' : 'Nothing starts before you answer.'
  const off = !on.length ? 'Nothing starts until you switch one on.' : free.length ? 'Sutra Pro must be open then. If it is closed, the work runs once when you open it again.' : 'A time that comes before that is left out.'
  return { h1, sub: more ? `${off} ${more[0].toUpperCase()}${more.slice(1)}.` : off }
}
function startWords(at: Date, now: Date): string {
  const words = comingWords(at, now)
  return /^(today|tomorrow)/.test(words) ? words.replace(', ', ' at ') : `on ${words.replace(', ', ' at ')}`
}

const TRIGGER: Record<RecurringRun['trigger'], string> = { schedule: 'by itself', catch_up: 'later, because Sutra Pro was closed', manual: 'by you' }
/** Pure: one earlier time in the list: "started by itself, done". */
export function runLine(run: RecurringRun): string {
  if (run.result === 'skipped') return `left out${run.reason ? `: ${run.reason}` : ''}`
  const words: Record<RecurringRun['result'], string> = { skipped: '', working: 'at work now', held: 'waits for a limit', waiting: 'waits for your answer', done: 'done', open_items: 'done, with something open', crashed: 'ended with a problem', stopped: 'stopped' }
  const folded = run.folded > 0 ? `, for ${run.folded > 1998 ? 'many' : run.folded + 1} times at once` : ''
  return `started ${TRIGGER[run.trigger]}${folded}, ${words[run.result]}`
}

/** Pure: the first time a schedule starts, from the form (local time, as the server counts); null while the form does not read. */
export function firstTime(schedule: RecurringBody['schedule'] | null, now: Date = new Date()): Date | null {
  if (!schedule) return null
  const at = new Date(now)
  at.setSeconds(0, 0)
  if (schedule.every === 'hour') {
    at.setMinutes(schedule.minute)
    if (at <= now) at.setHours(at.getHours() + 1)
    return at
  }
  at.setHours(schedule.hour ?? 0, schedule.minute)
  const fits = (d: Date): boolean => {
    const monday = (d.getDay() + 6) % 7
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    const day = { hour: true, day: true, weekdays: monday < 5, week: monday === schedule.weekday, month: d.getDate() === Math.min(schedule.day ?? 1, last) }
    return d > now && day[schedule.every]
  }
  for (let i = 0; i < 32 && !fits(at); i += 1) at.setDate(at.getDate() + 1)
  return at
}

/** Pure: a task that is there, as the form that changes it. */
export function draftOf(t: RecurringTask): RecurringDraft {
  const s = t.schedule
  const every = EVERY.find(([e]) => e === s?.every)?.[0] ?? 'weekdays'
  return { teamId: t.teamId, text: t.text, every, time: `${two(s?.hour ?? 9)}:${two(s?.minute ?? 0)}`, minute: String(s?.minute ?? 0), weekday: String(s?.weekday ?? 0), day: String(s?.day || 1) }
}
