import {
  cleanQuiet,
  itemsOf,
  MIN_MS,
  nudgeAllowed,
  offer,
  plan,
  quietLeft,
  titleFor,
  windowActive,
} from '../api/notify'
import type { HeadsUpRow, NeedsYouItem } from '../api/attention'

const need = (over: Partial<NeedsYouItem>): NeedsYouItem => ({
  messageId: 1,
  sessionId: 's',
  kind: 'question',
  deptId: 'landing',
  deptName: 'Landing page',
  text: 'hi',
  options: [],
  askedAt: '',
  waitingS: null,
  stale: false,
  changeId: null,
  ...over,
})
const head = (over: Partial<HeadsUpRow>): HeadsUpRow => ({
  kind: 'problem',
  tone: 'err',
  taskId: 'tsk_0a1b2c3d4e5f',
  deptId: 'sorting',
  deptName: 'Sorting',
  title: 't',
  status: 'crashed',
  text: 'Sorting broke',
  outcome: '',
  asked: '',
  at: '',
  sinceS: 0,
  retry: true,
  projectId: null,
  ...over,
})

describe('titleFor', () => {
  it('prefixes a positive count, replaces an existing one, strips at zero', () => {
    expect(titleFor('Sutra', 2)).toBe('(2) Sutra')
    expect(titleFor('(2) Sutra', 3)).toBe('(3) Sutra')
    expect(titleFor('(2) Sutra', 0)).toBe('Sutra')
  })
})

describe('itemsOf', () => {
  it('one entry per question/approval and per unseen problem; finished only when asked', () => {
    const needs = [need({ messageId: 42 }), need({ messageId: 60, kind: 'approval', deptName: '' })]
    const heads = [head({ taskId: 'tsk_0a1b2c3d4e5f', kind: 'problem' }), head({ taskId: 'tsk_1a2b3c4d5e6f', kind: 'finished', text: 'Done' })]
    const base = itemsOf(needs, heads, new Set())
    expect(base.map((i) => i.key)).toEqual(['q:42', 'q:60', 'p:tsk_0a1b2c3d4e5f'])
    expect(base[1].body).toMatch(/approval/)
    const withFin = itemsOf(needs, heads, new Set(), { finished: true })
    expect(withFin.map((i) => i.key)).toContain('f:tsk_1a2b3c4d5e6f')
  })
  it('drops a problem the owner marked seen', () => {
    const heads = [head({ taskId: 'tsk_0a1b2c3d4e5f', kind: 'problem' })]
    expect(itemsOf([], heads, new Set(['tsk_0a1b2c3d4e5f']))).toEqual([])
  })
})

describe('quiet hours + hourly cap', () => {
  it('cleanQuiet accepts a real window, rejects start===end or garbage', () => {
    expect(cleanQuiet({ start: '22:00', end: '07:00' })).toEqual({ start: '22:00', end: '07:00' })
    expect(cleanQuiet({ start: '09:00', end: '09:00' })).toBeNull()
    expect(cleanQuiet({ start: 'x', end: '07:00' })).toBeNull()
    expect(cleanQuiet(null)).toBeNull()
  })
  it('windowActive wraps midnight (inclusive start, exclusive end)', () => {
    const w = { start: '22:00', end: '07:00' }
    expect(windowActive(w, '23:30')).toBe(true)
    expect(windowActive(w, '06:59')).toBe(true)
    expect(windowActive(w, '07:00')).toBe(false)
    expect(windowActive(w, '12:00')).toBe(false)
    expect(windowActive(null, '23:30')).toBe(false)
  })
  it('quietLeft is the time to the end of the window, also over midnight', () => {
    const w = { start: '22:00', end: '07:00' }
    expect(quietLeft(w, new Date(2026, 11, 4, 23, 0))).toBe(8 * 3_600_000)
    expect(quietLeft(w, new Date(2026, 11, 4, 6, 30))).toBe(30 * 60_000)
    expect(quietLeft(w, new Date(2026, 11, 4, 12, 0))).toBe(0)
  })
  it('nudgeAllowed: an unknown rate or zero suppresses; a rolling hour otherwise', () => {
    const now = 1_000_000
    expect(nudgeAllowed([], now, null)).toBe(false)
    expect(nudgeAllowed([], now, 0)).toBe(false)
    expect(nudgeAllowed([now - 1000], now, 2)).toBe(true)
    expect(nudgeAllowed([now - 1000, now - 2000], now, 2)).toBe(false)
    expect(nudgeAllowed([now - 3_700_000], now, 1)).toBe(true) // older than an hour: forgotten
  })
})

describe('plan', () => {
  const q = { key: 'q:42', title: 'Sutra', body: 'b', ref: { kind: 'question' as const, messageId: 42 } }
  const env = { now: 0, focused: false, permission: 'granted' }

  it('the first update is settled silently (not news)', () => {
    const out = plan(null, [q], env)
    expect(out.notify).toEqual([])
    expect(out.state.started).toBe(true)
    expect(out.state.settled['q:42']).toBe(true)
  })

  it('a key becomes due MIN_MS after it is first seen, then announces when unfocused + granted', () => {
    const first = plan({ started: true, seen: {}, settled: {} }, [q], { ...env, now: 1000 })
    expect(first.notify).toEqual([]) // just seen: waits
    expect(first.wakeIn).toBe(MIN_MS)
    const due = plan(first.state, [q], { ...env, now: 1000 + MIN_MS })
    expect(due.notify.map((i) => i.key)).toEqual(['q:42'])
  })

  it('a due key settles silently when the window is in front, or notices are not allowed', () => {
    const seenState = { started: true, seen: { 'q:42': 0 }, settled: {} }
    for (const off of [{ focused: true }, { permission: 'default' }]) {
      const out = plan(seenState, [q], { ...env, now: MIN_MS, ...off })
      expect([out.notify, out.state.settled]).toEqual([[], { 'q:42': true }])
    }
  })

  it('a due key waits as long as the quiet hours hold', () => {
    const held = plan({ started: true, seen: { 'q:42': 0 }, settled: {} }, [q], { ...env, now: MIN_MS, holdMs: 5000 })
    expect([held.notify, held.wakeIn]).toEqual([[], 5000])
    expect(plan(held.state, [q], { ...env, now: MIN_MS + 5000 }).notify).toEqual([q])
  })

  it('a finished notice also needs the hourly cap', () => {
    const fin = { key: 'f:tsk_0a1b2c3d4e5f', title: 'Sutra', body: 'done', ref: { kind: 'finished' as const, taskId: 'tsk_0a1b2c3d4e5f' } }
    const seenState = { started: true, seen: { [fin.key]: 0 }, settled: {} }
    expect(plan(seenState, [fin], { now: MIN_MS, focused: false, permission: 'granted', nudgesPerHour: 0 }).notify).toEqual([])
    const ok = plan(seenState, [fin], { now: MIN_MS, focused: false, permission: 'granted', nudgesPerHour: 3, history: [] })
    expect(ok.notify.map((i) => i.key)).toEqual([fin.key])
    expect(ok.history).toHaveLength(1) // the ping spent one of the hour's budget
  })
})

describe('offer', () => {
  it('offers only when something waits, the browser has not asked, and the owner did not decline', () => {
    expect(offer(true, 'default', false)).toBe(true)
    expect(offer(false, 'default', false)).toBe(false)
    expect(offer(true, 'granted', false)).toBe(false)
    expect(offer(true, 'default', true)).toBe(false)
  })
})
