import type { WorkItem, WorkState, WorkTotals } from '../../api/work'
import type { State } from '../../components/ui/Mark'
import { runNames } from '../../lib/runNames'
import { clock, day } from '../../lib/when'
import { minutes } from '../reports/words'

export const STATE_NAMES: Record<WorkState, string> = { live: 'At work', ask: 'Needs you', done: 'Done', stopped: 'Stopped' }
export const usd = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** How an item stands, as a mark. */
export function markOf(item: WorkItem): State {
  if (item.state === 'live') return item.status === 'queued' || item.status === 'blocked' ? 'wait' : 'live'
  if (item.state === 'stopped') return item.status === 'failed' ? 'bad' : 'stop'
  return item.state
}

/** What each piece of work is called, by its key, with its time when another one of that day has the same name. */
export function namesOf(items: readonly WorkItem[], now: Date = new Date()): ReadonlyMap<string, { name: string; at: string }> {
  const names = runNames(items.map((i) => ({ id: i.key, title: i.title, request: i.request, at: i.createdAt })), now)
  return new Map(items.map((i) => {
    const { name, when } = names.get(i.key)!
    return [i.key, { name, at: when === day(i.createdAt, now) ? '' : clock(i.createdAt) }]
  }))
}

/** From its start to its end, or to now while it goes on, as the run report writes it; for a project the time its teams were at work, as its page writes it. '' when it never started. */
export function tookOf(item: WorkItem, now: number = Date.now()): string {
  if (item.kind === 'project') return item.minutes === null ? '' : minutes(item.minutes * 60)
  const from = Date.parse(item.startedAt ?? '')
  const to = item.endedAt ? Date.parse(item.endedAt) : item.state === 'live' || item.state === 'ask' ? now : NaN
  return Number.isFinite(from) && Number.isFinite(to) ? minutes((to - from) / 1000) : ''
}

const DAY = 86_400_000
const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const named = (d: Date, how: Intl.DateTimeFormatOptions): string => d.toLocaleDateString('en-GB', how)

/** When it was asked for: the clock today and yesterday, the weekday for the last few days, else the date. */
export function whenOf(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const back = Math.round((midnight(now) - midnight(d)) / DAY)
  return back <= 1 ? clock(iso) : back < 4 ? named(d, { weekday: 'long' }) : day(iso, now)
}

/** The head that an item stands under: "Today", "Yesterday", "Earlier in May", "April", "December 2025". */
export function groupOf(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Some time ago'
  const back = Math.round((midnight(now) - midnight(d)) / DAY)
  if (back <= 0) return 'Today'
  if (back === 1) return 'Yesterday'
  if (d.getFullYear() !== now.getFullYear()) return named(d, { month: 'long', year: 'numeric' })
  return `${d.getMonth() === now.getMonth() ? 'Earlier in ' : ''}${named(d, { month: 'long' })}`
}

export interface Group {
  name: string
  items: WorkItem[]
  /** How many it has; null when the group goes on over another page, which this page cannot count. */
  n: number | null
}
export function groupsOf(items: readonly WorkItem[], more: { before: boolean; after: boolean }, now: Date = new Date()): Group[] {
  const out: Group[] = []
  for (const item of items) {
    const name = groupOf(item.createdAt, now)
    const last = out[out.length - 1]
    if (last?.name === name) last.items.push(item)
    else out.push({ name, items: [item], n: null })
  }
  return out.map((g, i) => ({ ...g, n: (i === 0 && more.before) || (i === out.length - 1 && more.after) ? null : g.items.length }))
}

/** The one sentence of the page, and the line under it. */
export function headline(t: WorkTotals, now: Date = new Date()): { h1: string; sub: string } {
  const n = t.states.live + t.states.ask + t.states.done + t.states.stopped
  const since = t.since ? day(t.since, now) : ''
  const done = t.states.done === 0 ? 'None is done yet.' : t.states.done === n ? (n === 1 ? 'It is done.' : 'All of them are done.') : `${t.states.done.toLocaleString('en-US')} ${t.states.done === 1 ? 'is' : 'are'} done.`
  return {
    h1: `${n.toLocaleString('en-US')} ${n === 1 ? 'piece' : 'pieces'} of work${since ? ` since ${since}` : ''}.`,
    sub: `${done}${t.usd > 0 ? ` ${n === 1 ? 'It' : 'Together they'} cost ${usd(t.usd)}, at API prices.` : ''}`,
  }
}
