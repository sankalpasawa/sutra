import { describe, expect, it } from 'vitest'
import { clock, clockSeconds, date, day, howLong, lasting, longDate, longDay, runDay, runWhen, soFar, soon, when } from '../lib/when'

// a Tuesday
const NOW = new Date(2026, 4, 12, 15, 34)
const at = (y: number, m: number, d: number, h = 9, min = 51): Date => new Date(y, m - 1, d, h, min, 7)

describe('a moment', () => {
  it('has a clock time, with its seconds where they count, and a number is a Unix time in seconds', () => {
    const d = at(2026, 5, 12)
    expect([clock(d), clockSeconds(d), clock(d.getTime() / 1000), clock(d.toISOString())]).toEqual(['09:51', '09:51:07', '09:51', '09:51'])
  })
  it('that nobody recorded is no moment, never a wrong one', () => {
    // the engine's own clock has no date, so it is not one
    for (const bad of [null, undefined, '', '10:00:01', 'soon']) expect([clock, clockSeconds, date, longDate, day, longDay, runDay, when, runWhen].map((f) => f(bad))).toEqual(Array(9).fill(''))
  })
  it('has three letters for its month, the whole name where there is room, and its year when that is another one', () => {
    expect([at(2026, 4, 28), at(2025, 9, 2), at(2026, 5, 3)].map((d) => [date(d, NOW), longDate(d, NOW)])).toEqual([['28 Apr', '28 April'], ['2 Sep 2025', '2 September 2025'], ['3 May', '3 May']])
  })
  it('of a run has the name of its day in the last week', () => {
    const days = [at(2026, 5, 12), at(2026, 5, 11), at(2026, 5, 10), at(2026, 5, 6), at(2026, 5, 5), at(2026, 4, 28)]
    expect(days.map((d) => runDay(d, NOW))).toEqual(['today', 'yesterday', 'Sunday', 'Wednesday', '5 May', '28 Apr'])
    expect(days.map((d) => day(d, NOW))).toEqual(['today', 'yesterday', '10 May', '6 May', '5 May', '28 Apr'])
    expect(days.slice(0, 3).map((d) => runWhen(d, NOW))).toEqual(['09:51', 'yesterday, 09:51', 'Sunday, 09:51'])
    expect(longDay(days[5], NOW)).toBe('28 April')
  })
  it('to come is today, tomorrow, the name of its day within a week, or its date', () => {
    expect([at(2026, 5, 12, 18), at(2026, 5, 13), at(2026, 5, 15), at(2026, 5, 18), at(2026, 5, 19), at(2026, 6, 1)].map((d) => soon(d, NOW))).toEqual(['today', 'tomorrow', 'Friday', 'Monday', '19 May', '1 June'])
  })
})

describe('a length of time', () => {
  const SECONDS = [12, 60, 5700, 7140, 7200, 11_400, 13_800, 200_000]
  it('counts the minutes on up to three hours, in a fact and in a sentence', () => {
    expect(SECONDS.map(howLong)).toEqual(['12 s', '1 min', '95 min', '119 min', '2 h', '3 h 10 min', '3 h 50 min', '2 days'])
    expect(SECONDS.slice(0, 3).map(soFar)).toEqual(['under 1 min', '1 min', '95 min'])
    expect(SECONDS.map(lasting)).toEqual(['less than a minute', '1 minute', '95 minutes', '119 minutes', '2 hours', '3 hours', '4 hours', '2 days'])
  })
})
