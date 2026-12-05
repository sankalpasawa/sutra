/** FIX-WEB-SHELL 5: the minute and thousand splits were decided before the number was rounded, so a figure just under a boundary printed
 *  past it: "1 m 60 s", "59 m 60 s", "60 s", "10.0 s" beside "10 s", "1000k". The rounding is carried to the next unit. */
import { fmtCount, fmtDuration } from '../components/session/format'

describe('fmtDuration never prints 60 of a unit', () => {
  it.each([
    [null, ''],
    [0, '<1 s'],
    [999, '<1 s'],
    [1000, '1.0 s'],
    [1200, '1.2 s'],
    [9949, '9.9 s'],
    [9950, '10 s'], // not "10.0 s" beside "10 s"
    [9999, '10 s'],
    [10_000, '10 s'],
    [41_000, '41 s'],
    [59_400, '59 s'],
    [59_499, '59 s'],
    [59_500, '1 m'], // not "60 s"
    [59_600, '1 m'],
    [60_000, '1 m'],
    [119_499, '1 m 59 s'],
    [119_700, '2 m'], // not "1 m 60 s"
    [125_000, '2 m 5 s'],
    [3_599_499, '59 m 59 s'],
    [3_599_700, '1 h 0 m'], // not "59 m 60 s"
    [3_600_000, '1 h 0 m'],
    [5_400_000, '1 h 30 m'],
  ])('%s ms is %j', (ms, words) => {
    expect(fmtDuration(ms)).toBe(words)
  })

  it('no output, for any millisecond count over 20 minutes, holds a 60 in a seconds or minutes slot', () => {
    for (let ms = 0; ms <= 3_700_000; ms += 137) {
      const out = fmtDuration(ms)
      expect(out, `${ms} ms`).not.toMatch(/\b60 [sm]\b/)
    }
  })
})

describe('fmtCount never prints 1000k or 10.0k', () => {
  it.each([
    [null, ''],
    [0, '0'],
    [999, '999'],
    [1000, '1.0k'],
    [1234, '1.2k'],
    [9949, '9.9k'],
    [9950, '10k'], // not "10.0k"
    [9999, '10k'],
    [10_000, '10k'],
    [12_345, '12k'],
    [999_499, '999k'],
    [999_500, '1.0m'], // not "1000k"
    [999_999, '1.0m'],
    [1_000_000, '1.0m'],
    [12_345_678, '12m'],
  ])('%s is %j', (n, words) => {
    expect(fmtCount(n)).toBe(words)
  })
})
