/** The words of the Work page: how an item stands, how long it took, when it was asked for, and the page's one sentence. */
import { mapWorkItem } from '../api/work'
import type { WorkItem } from '../api/work'
import { groupOf, groupsOf, headline, markOf, tookOf, whenOf } from '../screens/work/words'

const now = new Date('2026-05-12T15:37:00')
const at = (iso: string, over: Record<string, unknown> = {}): WorkItem => mapWorkItem({ kind: 'task', id: `tsk_${iso}`, status: 'done', created_at: iso, ...over })!

describe('when it was asked for', () => {
  it('is the clock today and yesterday, the weekday just before that, else the date', () => {
    expect(whenOf('2026-05-12T07:34:00', now)).toBe('07:34')
    expect(whenOf('2026-05-11T18:11:00', now)).toBe('18:11')
    expect(whenOf('2026-05-10T17:20:00', now)).toBe('Sunday')
    expect(whenOf('2026-05-07T11:00:00', now)).toBe('7 May')
    expect(whenOf('not a date', now)).toBe('')
  })

  it('stands under a head for its day, its month or its year', () => {
    expect(['2026-05-12T00:01:00', '2026-05-11T23:59:00', '2026-05-03T10:00:00', '2026-04-30T10:00:00', '2025-12-02T10:00:00', ''].map((d) => groupOf(d, now))).toEqual(['Today', 'Yesterday', 'Earlier in May', 'April', 'December 2025', 'Some time ago'])
  })

  it('counts a head only when this page holds all of it', () => {
    const items = [at('2026-05-12T10:00:00'), at('2026-05-12T09:00:00'), at('2026-05-11T09:00:00'), at('2026-05-03T09:00:00')]
    const n = (more: { before: boolean; after: boolean }): Array<number | null> => groupsOf(items, more, now).map((g) => g.n)
    expect(n({ before: false, after: false })).toEqual([2, 1, 1])
    expect(n({ before: true, after: false })).toEqual([null, 1, 1])
    expect(n({ before: false, after: true })).toEqual([2, 1, null])
  })
})

describe('how long it took', () => {
  const start = '2026-05-12T14:00:00'
  it('runs from its start to its end, and to now while it goes on or waits', () => {
    expect(tookOf(at(start, { started_at: start, ended_at: '2026-05-12T14:31:00' }), now.getTime())).toBe('31 min')
    expect(tookOf(at(start, { started_at: start, status: 'running' }), now.getTime())).toBe('97 min')
  })
  it('of a request that waited for an answer is the time at work only, as the page of the run says it', () => {
    expect(tookOf(at(start, { started_at: start, ended_at: '2026-05-12T14:35:00', minutes: 0.4 }), now.getTime())).toBe(tookOf(at(start, { kind: 'project', minutes: 0.4 })))
    expect(tookOf(at(start, { started_at: start, status: 'waiting_user', minutes: 3 }), now.getTime())).toBe('3 min')
  })
  it('rounds to the nearest minute, as the run report does', () => {
    expect(tookOf(at(start, { started_at: start, ended_at: '2026-05-12T14:30:40' }), now.getTime())).toBe('31 min')
  })
  it('of a project is the time its teams were at work, as its own page says it', () => {
    expect(tookOf(at(start, { kind: 'project', started_at: start, ended_at: '2026-05-12T15:20:00', minutes: 59.7 }), now.getTime())).toBe('1 h')
    expect(tookOf(at(start, { kind: 'project', started_at: start, ended_at: '2026-05-12T15:20:00', minutes: null }), now.getTime())).toBe('')
  })
  it('says nothing for one that never started, or that ended without a time', () => {
    expect(tookOf(at(start, { status: 'queued' }), now.getTime())).toBe('')
    expect(tookOf(at(start, { started_at: start }), now.getTime())).toBe('')
  })
})

it('one that waits for its turn is not shown as at work, and one that could not finish is not shown as stopped by you', () => {
  expect(['running', 'queued', 'waiting_user', 'done', 'stopped', 'failed'].map((status) => markOf(at('2026-05-12T10:00:00', { status })))).toEqual(['live', 'wait', 'ask', 'done', 'stop', 'bad'])
})

describe('the sentence of the page', () => {
  const totals = (states: Partial<Record<'live' | 'ask' | 'done' | 'stopped', number>>, usd = 0) => ({ total: 0, states: { live: 0, ask: 0, done: 0, stopped: 0, ...states }, usd, since: '2026-05-01T12:00:00' })
  it('counts all of it, whatever state is picked, and says what it cost', () => {
    expect(headline(totals({ live: 2, ask: 3, done: 7, stopped: 2 }, 131.7), now)).toEqual({ h1: '14 pieces of work since 1 May.', sub: '7 are done. Together they cost $131.70, at API prices.' })
  })
  it('reads well for one, for none done and for all done', () => {
    expect(headline(totals({ done: 1 }, 2), now)).toEqual({ h1: '1 piece of work since 1 May.', sub: 'It is done. It cost $2.00, at API prices.' })
    expect(headline(totals({ live: 2 }), now).sub).toBe('None is done yet.')
    expect(headline(totals({ done: 1204 }), now)).toEqual({ h1: '1,204 pieces of work since 1 May.', sub: 'All of them are done.' })
  })
})
