/** Wave 11 FEAT-WEB: the parts of a page, read from its source (pure), and the width a page is drawn at (pure). */
import { describe, expect, it } from 'vitest'
import { DEVICE_WIDTH, deviceScale } from '../components/ui/PageFrame'
import { changeDraft, MAX_PARTS, pageSections, parsePageParts, WHOLE_PAGE_DRAFT } from '../screens/team/page/pageParts'
import type { StudioPart } from '../api/teamRun'

const titles = (html: string): string[] => parsePageParts(html).map((p) => `${p.kind}:${p.title}`)

describe('parsePageParts', () => {
  it('names header, nav, sections, footer in document order, each by its own heading or label', () => {
    expect(
      titles(`<header><h1>Bean There</h1></header><nav aria-label="Main menu"></nav>
        <main><section id="hours-and-map"><h2>Hours &amp; map</h2></section><section id="contact"></section></main><footer></footer>`),
    ).toEqual(['header:Bean There', 'nav:Main menu', 'section:Hours & map', 'section:Contact', 'footer:footer'])
  })

  it('leaves a main that only holds other parts out, and keeps one that holds none', () => {
    expect(titles('<main><section id="a"><h2>A</h2></section></main>')).toEqual(['section:A'])
    expect(titles('<main><p>Just words</p></main>')).toEqual(['main:main content'])
  })

  it('lists a heading that is not inside a named part, and not twice one that only repeats its part', () => {
    expect(titles('<h1>Welcome</h1><section id="s"><h2>Menu</h2></section><section id="t"><p>x</p><h2>Prices</h2></section>')).toEqual(['h1:Welcome', 'section:Menu', 'section:Prices'])
  })

  it('takes words, never code: script, style and template content is not a title', () => {
    expect(titles('<section id="s"><h2>Safe<script>alert(1)</script><style>x{}</style><template>T</template></h2></section>')).toEqual(['section:Safe'])
  })

  it('clips a long title and stops at MAX_PARTS', () => {
    const long = 'x'.repeat(200)
    const [one] = parsePageParts(`<section id="a"><h2>${long}</h2></section>`)
    expect(one.title.length).toBe(80)
    expect(one.title.endsWith('…')).toBe(true)
    const many = Array.from({ length: MAX_PARTS + 10 }, (_, i) => `<section id="s${i}"></section>`).join('')
    expect(parsePageParts(many)).toHaveLength(MAX_PARTS)
  })

  it('gives no parts for text that is not a page, and ids that are unique', () => {
    expect(parsePageParts('')).toEqual([])
    expect(parsePageParts('{"json": true}')).toEqual([])
    const ids = parsePageParts('<header></header><nav></nav><footer></footer>').map((p) => p.id)
    expect(new Set(ids).size).toBe(3)
  })

  it('never runs what it reads: a script, a handler and a frame in the source do nothing', () => {
    const w = window as unknown as { __ran?: number }
    delete w.__ran
    parsePageParts('<script>window.__ran = 1</script><img src="x" onerror="window.__ran = 2"><iframe src="javascript:window.__ran = 3"></iframe><section id="a"></section>')
    expect(w.__ran).toBeUndefined()
  })
})

describe('the drafts', () => {
  it('start the sentence and stop at the colon, for a part and for the whole page', () => {
    expect(changeDraft('Hours and map')).toBe('On the Hours and map: ')
    expect(WHOLE_PAGE_DRAFT).toBe('On the page: ')
  })
})

describe('pageSections', () => {
  it('keeps the parts of the site document, in plan order', () => {
    const p = (sec: string, doc: string): StudioPart => ({ sec, name: sec, doc, kind: 'developer', person: 'dev', st: 'next', fixing: false, fixes: 0, workflows: [] }) as StudioPart
    expect(pageSections([p('a', 'site'), p('b', 'prd'), p('c', 'site')]).map((x) => x.sec)).toEqual(['a', 'c'])
  })
})

describe('deviceScale', () => {
  it('fits the width to the room, never enlarges, and is 1 where nothing is measured', () => {
    expect(DEVICE_WIDTH).toEqual({ laptop: 1280, phone: 390 })
    expect(deviceScale('laptop', 640)).toBe(0.5)
    expect(deviceScale('laptop', 2000)).toBe(1)
    expect(deviceScale('phone', 195)).toBe(0.5)
    expect(deviceScale('phone', 600)).toBe(1)
    expect(deviceScale('laptop', 0)).toBe(1)
  })
})
