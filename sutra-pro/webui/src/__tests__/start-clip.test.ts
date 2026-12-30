// @vitest-environment node
import { judgeStartClip, overflowed, START_VIEWPORTS } from '../../scripts/layout/start-clip.mjs'
import start from '../styles/start-page.css?raw'

/** START-CLIP: the Start page is never cut off at the top. Two proofs: the CSS contract (a scroller is never centred with plain `center`), and the measured check `npm run test:layout:start` (scripts/layout/start-clip.mjs), whose judge is proven here on
 *  recorded measurements: the heading at 1280x600 started 11.6px above the top of the scroller, where it cannot be scrolled to. */

const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The declarations of the LAST rule whose selector list is exactly `selector`, or null. */
function ruleOf(css: string, selector: string): string | null {
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = squash(css)
  let found: string | null = null
  for (let m = re.exec(text); m; m = re.exec(text)) if (m[1]!.trim() === selector) found = m[2]!.trim()
  return found
}

describe('the Start page CSS', () => {
  it('centres the page only while it fits: a page taller than the window starts at the top, where it can be scrolled to', () => {
    const page = ruleOf(start.slice(0, start.indexOf('@media')), '.st-in')
    expect(page).toContain('overflow: auto')
    expect(page).toContain('justify-content: safe center')
  })

  it('gives the heading no width of its own, so it is one line wherever it fits (V-HERO)', () => {
    expect(ruleOf(start, '.st-h1')).not.toMatch(/max-width/)
  })
})

const at = (viewport: [number, number], over: Record<string, unknown> = {}) => ({
  found: true,
  scrollerTop: 0,
  scrollTop: 0,
  h1Top: 48,
  h1Text: 'What should we make next?',
  highestChildTop: 48,
  scrollHeight: 967,
  clientHeight: viewport[1],
  ...over,
})

describe('judgeStartClip', () => {
  it('names the four sizes of the brief, then a short window the page always overflows', () => {
    expect(START_VIEWPORTS).toEqual([
      [1440, 900],
      [1280, 800],
      [1024, 800],
      [768, 800],
      [1280, 500],
    ])
  })

  it('passes a heading at or below the scroller top, to the sub-pixel', () => {
    expect(judgeStartClip(at([1280, 800]), [1280, 800])).toEqual([])
    expect(judgeStartClip(at([1280, 800], { scrollerTop: 10, h1Top: 9.6, highestChildTop: 9.6 }), [1280, 800])).toEqual([])
  })

  it('fails a heading above the top edge, with how far and at which size', () => {
    expect(judgeStartClip(at([1280, 800], { h1Top: -35.6, highestChildTop: -35.6 }), [1280, 800])).toEqual([
      '1280x800: the heading "What should we make next?" starts 35.6px above the scroller\'s top edge and cannot be scrolled to',
      '1280x800: content starts 35.6px above the scroller\'s top edge',
    ])
  })

  it('fails when the heading is fine but something else starts above the top', () => {
    expect(judgeStartClip(at([1024, 800], { highestChildTop: -3 }), [1024, 800])).toEqual(['1024x800: content starts 3.0px above the scroller\'s top edge'])
  })

  it('fails a page that was not at scrollTop 0 or has no heading', () => {
    expect(judgeStartClip(at([1440, 900], { scrollTop: 40 }), [1440, 900])).toEqual(['1440x900: the scroller would not sit at scrollTop 0 (40)'])
    expect(judgeStartClip({ found: false }, [768, 800])).toEqual(['768x800: no Start page with a heading was found'])
    expect(judgeStartClip(null, [768, 800])).toEqual(['768x800: no Start page with a heading was found'])
  })
})

describe('overflowed', () => {
  it('is true only when the page is taller than its window, so a run where nothing overflowed cannot pass', () => {
    expect(overflowed(at([1280, 500], { scrollHeight: 829 }))).toBe(true)
    expect(overflowed(at([1280, 800], { scrollHeight: 800 }))).toBe(false)
    expect(overflowed(at([1280, 800], { scrollHeight: 801 }))).toBe(false) // one pixel is rounding
    expect(overflowed({ found: false })).toBe(false)
  })
})
