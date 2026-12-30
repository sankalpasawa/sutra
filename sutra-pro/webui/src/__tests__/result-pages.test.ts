import { PAGE_SLACK, RESULT_CHUNK, RESULT_PAGE } from '../api/teamResult'
import { cutAt, pageSpan } from '../screens/team/result/record'
import { serveResult } from '../test/resultServer'

/** The byte-range pager of the Result tab: where each page lies (`pageSpan`), and what a page is made of once the engine has cut it (`cutAt`). The engine is stood in
 *  for by `serve` (test/resultServer.ts), which does what `engine/runout.py _cut` does: it starts a part at the first character that begins at or after `offset`, ends it at the last whole
 *  character that fits in `limit` bytes, and says where the next part starts (`next`). The property that matters: the pages, laid end to end, are the file, with no
 *  character lost or doubled at any page edge, for 1-, 2-, 3- and 4-byte characters at every alignment. */

const enc = new TextEncoder()

/** What `runout.chunk` answers for the copy `bytes` (the shared stand-in, `test/resultServer.ts`). */
const serve = serveResult

/** The whole file as the pager reads it: every page asked for as the app asks (offset = from, limit = its bytes + the slack), cut at the page's end. */
function readPages(text: string, per: number, fromEnd: boolean): { pages: string[]; asked: Array<[number, number]> } {
  const bytes = enc.encode(text)
  const { pages } = pageSpan(bytes.length, 1, per, fromEnd)
  const out: string[] = []
  const asked: Array<[number, number]> = []
  for (let n = 1; n <= pages; n += 1) {
    const span = pageSpan(bytes.length, n, per, fromEnd)
    const limit = span.to - span.from + PAGE_SLACK
    asked.push([span.from, limit])
    const got = serve(bytes, span.from, limit)
    out.push(cutAt(got.text, got.next, span.to))
  }
  return { pages: out, asked }
}

const SAMPLE = ['a', 'é', '€', '😀', 'z', '\n', 'ß', '漢', '😀😀', 'q'].join('')

describe('pageSpan: where the pages of a text result lie', () => {
  it('cuts 600,000 bytes into 250,000 + 250,000 + 100,000, from the start', () => {
    const spans = [1, 2, 3].map((n) => pageSpan(600000, n, 250000, false))
    expect(spans).toEqual([
      { pages: 3, from: 0, to: 250000 },
      { pages: 3, from: 250000, to: 500000 },
      { pages: 3, from: 500000, to: 600000 },
    ])
  })

  it('reads a log from its end: the short page is FIRST and the last page is a whole 250,000', () => {
    const spans = [1, 2, 3].map((n) => pageSpan(600000, n, 250000, true))
    expect(spans).toEqual([
      { pages: 3, from: 0, to: 100000 },
      { pages: 3, from: 100000, to: 350000 },
      { pages: 3, from: 350000, to: 600000 },
    ])
  })

  it('a file of exactly whole pages has no short page, either way', () => {
    for (const fromEnd of [false, true]) {
      expect([1, 2].map((n) => pageSpan(500000, n, 250000, fromEnd))).toEqual([
        { pages: 2, from: 0, to: 250000 },
        { pages: 2, from: 250000, to: 500000 },
      ])
    }
  })

  it('a file that fits one page, an empty file and a page number out of range are one page [0, size)', () => {
    expect(pageSpan(40, 1, 250000, false)).toEqual({ pages: 1, from: 0, to: 40 })
    expect(pageSpan(40, 1, 250000, true)).toEqual({ pages: 1, from: 0, to: 40 })
    expect(pageSpan(0, 1, 250000, false)).toEqual({ pages: 1, from: 0, to: 0 })
    expect(pageSpan(0, 1, 250000, true)).toEqual({ pages: 1, from: 0, to: 0 })
    expect(pageSpan(600000, 9, 250000, false)).toEqual(pageSpan(600000, 3, 250000, false))
    expect(pageSpan(600000, 0, 250000, false)).toEqual(pageSpan(600000, 1, 250000, false))
  })

  it('the pages tile the file: each starts where the last ended, none is empty, and none is longer than a page (every size, both ways)', () => {
    for (const per of [1, 4, 7, 250000]) {
      for (const size of [1, per - 1, per, per + 1, 2 * per, 2 * per + 1, 3 * per - 1].filter((n) => n >= 1)) {
        for (const fromEnd of [false, true]) {
          const { pages } = pageSpan(size, 1, per, fromEnd)
          let at = 0
          for (let n = 1; n <= pages; n += 1) {
            const s = pageSpan(size, n, per, fromEnd)
            expect(s.from, `${size}/${per} page ${n}`).toBe(at)
            expect(s.to - s.from, `${size}/${per} page ${n}`).toBeGreaterThan(0)
            expect(s.to - s.from, `${size}/${per} page ${n}`).toBeLessThanOrEqual(per)
            at = s.to
          }
          expect(at).toBe(size)
        }
      }
    }
  })

  it('a page and its slack fit the one request the engine answers', () => {
    expect(RESULT_PAGE + PAGE_SLACK).toBeLessThanOrEqual(RESULT_CHUNK)
    expect(PAGE_SLACK).toBe(3)
  })
})

describe('cutAt: a page drops the characters that begin at or after its end', () => {
  it('drops nothing when the part ends on the page edge', () => {
    expect(cutAt('abc', 13, 13)).toBe('abc')
  })

  it('drops the slack of one-byte characters: a part that ends 3 bytes past the page edge', () => {
    expect(cutAt('abcdef', 106, 103)).toBe('abc')
  })

  it('keeps a character that begins before the edge and ends after it (the slack is for this one)', () => {
    // bytes: a (100) € (101-103) b (104): the edge is 102, inside the euro sign, which began at 101
    expect(cutAt('a€b', 105, 102)).toBe('a€')
    // a 4-byte character that begins on the last byte before the edge
    expect(cutAt('😀', 104, 101)).toBe('😀')
  })

  it('drops a character that begins exactly on the edge', () => {
    expect(cutAt('a€', 104, 101)).toBe('a')
    expect(cutAt('é', 102, 100)).toBe('')
  })

  it('counts a surrogate pair as one 4-byte character', () => {
    expect(cutAt('x😀y', 106, 101)).toBe('x')
    expect(cutAt('x😀y', 106, 102)).toBe('x😀')
  })
})

describe('the pages laid end to end are the file, whatever the characters and wherever the edges fall', () => {
  it('every page size from 1 to 11 bytes, read from the start and from the end, over 1-, 2-, 3- and 4-byte characters', () => {
    const text = SAMPLE.repeat(3)
    for (let per = 1; per <= 11; per += 1) {
      for (const fromEnd of [false, true]) {
        const got = readPages(text, per, fromEnd)
        expect(got.pages.join(''), `per ${per}, fromEnd ${fromEnd}`).toBe(text)
      }
    }
  })

  it('every length of file, so every alignment of the last page', () => {
    for (let n = 0; n <= SAMPLE.length * 2; n += 1) {
      const text = Array.from(SAMPLE.repeat(2)).slice(0, n).join('')
      for (const per of [3, 5, 8]) expect(readPages(text, per, false).pages.join(''), `${n} chars, per ${per}`).toBe(text)
    }
  })

  it('a request is the page start and the page length + 3, exactly', () => {
    const text = 'a'.repeat(17)
    expect(readPages(text, 8, false).asked).toEqual([
      [0, 11],
      [8, 11],
      [16, 4],
    ])
    expect(readPages(text, 8, true).asked).toEqual([
      [0, 4],
      [1, 11],
      [9, 11],
    ])
  })

  it('without the slack a character that straddles a page edge is lost (what the 3 bytes are for)', () => {
    const bytes = enc.encode('a€€€b')
    const span = pageSpan(bytes.length, 1, 3, false) // page 1 is bytes 0-2: a and the first two bytes of the first euro sign
    const tight = serve(bytes, span.from, span.to - span.from) // no slack
    expect(tight.text).toBe('a') // the euro sign is left for the next part, which starts at byte 3, in the middle of it: it is never shown
    const next = serve(bytes, 3, 3)
    expect(next.text).not.toContain('€') // the straddling character is in neither part
    const slack = serve(bytes, span.from, span.to - span.from + PAGE_SLACK)
    expect(cutAt(slack.text, slack.next, span.to)).toBe('a€')
  })
})
