import { applyBaseline, contrastRatio, judge, junkOf, parseColour, RULE_IDS, rawMarkdownOf } from '../../scripts/layout/rules.mjs'
import type { Finding, PageRecords } from '../../scripts/layout/rules.mjs'
import config from '../../scripts/layout/config.mjs'

/** The pure rules of the layout audit (scripts/layout/rules.mjs). Each rule gets one violating and one compliant
 *  hand-made record; selftest.mjs proves the same rules against a real browser. */

const empty = (over: Partial<PageRecords> = {}): PageRecords => ({
  viewport: { width: 1000, height: 800 },
  docScrollWidth: 1000,
  clip: [],
  boxes: [],
  labels: [],
  iconRows: [],
  rails: [],
  toolbars: [],
  stages: [],
  cardGrids: [],
  bubbles: [],
  messages: [],
  longText: [],
  smallText: [],
  textNodes: [],
  hscrollers: [],
  clippedTop: [],
  fieldBoxes: [],
  ...over,
})
const rulesOf = (r: PageRecords): string[] => judge(r).map((f) => f.rule)
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })
const label = (over: Partial<PageRecords['labels'][number]> = {}) => ({ sel: 'span.lbl', text: 'Add files', chars: 9, words: 2, lines: 1, width: 80, fontSize: 14, control: false, ...over })

describe('the rules cover every id the brief names, and an empty page is clean', () => {
  it('lists R1-R18 exactly', () => {
    expect(RULE_IDS).toEqual([
      'page-hscroll',
      'clipped-x',
      'past-viewport',
      'label-wraps',
      'narrow-column',
      'icon-label-centre',
      'rail',
      'toolbar-heights',
      'collapsed-stage',
      'card-rows',
      'empty-bubble',
      'raw-markdown',
      'junk-text',
      'unclamped-long-text',
      'min-font',
      'unexpected-hscroll',
      'clipped-top',
      'field-edge',
    ])
  })
  it('finds nothing on a page with nothing wrong', () => {
    expect(judge(empty())).toEqual([])
  })
})

describe('R1 page-hscroll', () => {
  it('flags a page wider than the viewport', () => {
    expect(judge(empty({ docScrollWidth: 16003 }))).toEqual([{ rule: 'page-hscroll', selector: 'html', detail: 'scrollWidth 16003 > 1000', severity: 'error' }])
  })
  it('lets the page be exactly the viewport, or one pixel over (rounding)', () => {
    expect(rulesOf(empty({ docScrollWidth: 1000 }))).toEqual([])
    expect(rulesOf(empty({ docScrollWidth: 1001 }))).toEqual([])
    expect(rulesOf(empty({ docScrollWidth: 1002 }))).toEqual(['page-hscroll'])
  })
})

describe('R2 clipped-x', () => {
  const clip = { sel: 'div.card', overflowX: 'hidden', textOverflow: 'clip', scrollWidth: 300, clientWidth: 100 }
  it('flags content wider than the box that clips it', () => {
    expect(judge(empty({ clip: [clip] }))).toEqual([{ rule: 'clipped-x', selector: 'div.card', detail: 'scrollWidth 300 > clientWidth 100', severity: 'error' }])
  })
  it('lets an intentional ellipsis and a box that fits through', () => {
    expect(rulesOf(empty({ clip: [{ ...clip, textOverflow: 'ellipsis' }] }))).toEqual([])
    expect(rulesOf(empty({ clip: [{ ...clip, scrollWidth: 101 }] }))).toEqual([])
  })
})

describe('R3 past-viewport', () => {
  const past = { sel: 'button.send', right: 1040, position: 'static', inHScroller: false }
  it('flags a visible box that ends beyond the viewport', () => {
    expect(judge(empty({ boxes: [past] }))).toEqual([{ rule: 'past-viewport', selector: 'button.send', detail: 'right 1040 > 1000', severity: 'error' }])
  })
  it('exempts a fixed box and a box inside a sideways scroll container', () => {
    expect(rulesOf(empty({ boxes: [{ ...past, position: 'fixed' }] }))).toEqual([])
    expect(rulesOf(empty({ boxes: [{ ...past, inHScroller: true }] }))).toEqual([])
  })
  it('lets a box end within one pixel of the viewport', () => {
    expect(rulesOf(empty({ boxes: [{ ...past, right: 1001 }] }))).toEqual([])
  })
})

describe('R4 label-wraps', () => {
  it('flags a two-word label that spans two lines', () => {
    expect(judge(empty({ labels: [label({ lines: 2, width: 33 })] }))).toEqual([
      { rule: 'label-wraps', selector: 'span.lbl', detail: '"Add files" in 2 lines, width 33px', severity: 'error' },
    ])
  })
  it('lets a one-line label, and a sentence that wraps, through', () => {
    expect(rulesOf(empty({ labels: [label({ lines: 1 })] }))).toEqual([])
    expect(rulesOf(empty({ labels: [label({ lines: 2, words: 9, chars: 39, text: 'a sentence that wraps over two lines ok' })] }))).toEqual([])
  })
  it('flags a three-word label inside a control that spans two lines (the owner\'s "Logs & diagnostics" button)', () => {
    const btn = label({ sel: 'a.btn', text: 'Logs & diagnostics', chars: 18, words: 3, lines: 2, width: 100, control: true })
    expect(judge(empty({ labels: [btn] }))).toEqual([
      { rule: 'label-wraps', selector: 'a.btn', detail: '"Logs & diagnostics" in 2 lines, width 100px', severity: 'error' },
    ])
  })
  it('lets the same three words wrap when they are not in a control, and a control sentence over 40 characters', () => {
    expect(rulesOf(empty({ labels: [label({ text: 'Logs & diagnostics', chars: 18, words: 3, lines: 2, control: false })] }))).toEqual([])
    expect(rulesOf(empty({ labels: [label({ lines: 2, words: 9, chars: 41, control: true })] }))).toEqual([])
  })
  it('lets a long single word wrap (over 40 characters)', () => {
    expect(rulesOf(empty({ labels: [label({ lines: 2, words: 1, chars: 41 })] }))).toEqual([])
  })
})

describe('R5 narrow-column', () => {
  const narrow = label({ sel: 'label.outpick-label', text: 'What should we make?', chars: 20, words: 4, lines: 4, width: 46, fontSize: 14 })
  it('flags text over 3+ lines in a column narrower than 8em', () => {
    expect(judge(empty({ labels: [narrow] }))).toEqual([
      { rule: 'narrow-column', selector: 'label.outpick-label', detail: '4 lines at 46px (3.3em) "What should we make?"', severity: 'error' },
    ])
  })
  it('lets a wide column and a two-line text through', () => {
    expect(rulesOf(empty({ labels: [{ ...narrow, width: 112 }] }))).toEqual([]) // exactly 8em
    expect(rulesOf(empty({ labels: [{ ...narrow, lines: 2 }] }))).toEqual([])
  })
})

describe('R6 icon-label-centre', () => {
  const row = { sel: 'button.tab', svgCentre: 100, textCentre: 110, singleLine: true }
  it('flags an icon more than 2px off its label centre line', () => {
    expect(judge(empty({ iconRows: [row] }))).toEqual([{ rule: 'icon-label-centre', selector: 'button.tab', detail: 'centres differ by 10.0px', severity: 'error' }])
  })
  it('lets aligned centres, 2px of slack, and a multi-line label through', () => {
    expect(rulesOf(empty({ iconRows: [{ ...row, textCentre: 100 }] }))).toEqual([])
    expect(rulesOf(empty({ iconRows: [{ ...row, textCentre: 102 }] }))).toEqual([])
    expect(rulesOf(empty({ iconRows: [{ ...row, singleLine: false }] }))).toEqual([])
  })
})

describe('R7 rail', () => {
  const rail = (over: Partial<PageRecords['rails'][number]> = {}): PageRecords['rails'][number] => ({
    sel: 'nav.rail',
    box: box(0, 0, 60, 400),
    children: [
      { sel: 'a.i1', centreX: 30 },
      { sel: 'a.i2', centreX: 30 },
    ],
    glyphs: [
      { sel: 'a.i1', centreX: 30 },
      { sel: 'a.i2', centreX: 30 },
    ],
    badges: [],
    ...over,
  })
  it('flags children that do not share an x-centre', () => {
    const bad = rail({ children: [{ sel: 'a.i1', centreX: 12 }, { sel: 'a.i2', centreX: 30 }] })
    expect(judge(empty({ rails: [bad] }))).toEqual([{ rule: 'rail', selector: 'nav.rail', detail: 'x centres 12,30', severity: 'error' }])
  })
  it('flags one glyph shifted inside rows whose boxes are aligned (the bell)', () => {
    const bad = rail({ glyphs: [{ sel: 'a.i1', centreX: 30 }, { sel: 'a.bell', centreX: 12 }, { sel: 'a.i3', centreX: 30 }] })
    expect(judge(empty({ rails: [bad] }))).toEqual([
      { rule: 'rail', selector: 'a.bell', detail: 'glyph x centres 30,12,30 (off the common line: a.bell)', severity: 'error' },
    ])
  })
  it('flags a badge that leaves the rail', () => {
    const bad = rail({ badges: [{ sel: 'span.badge-dot', box: box(-4, 0, 4, 8), glyph: box(20, 10, 36, 26) }] })
    expect(rulesOf(empty({ rails: [bad] }))).toEqual(['rail'])
  })
  it('flags a badge whose centre sits on its glyph', () => {
    const bad = rail({ badges: [{ sel: 'span.badge-dot', box: box(24, 14, 32, 22), glyph: box(20, 10, 36, 26) }] })
    expect(judge(empty({ rails: [bad] }))[0]?.detail).toBe('badge centre is on top of its glyph')
  })
  it('lets aligned children and a corner badge through', () => {
    const good = rail({ badges: [{ sel: 'span.badge-dot', box: box(34, 2, 42, 10), glyph: box(22, 12, 38, 28) }] })
    expect(rulesOf(empty({ rails: [good] }))).toEqual([])
    expect(rulesOf(empty({ rails: [rail({ children: [{ sel: 'a', centreX: 30 }, { sel: 'b', centreX: 31 }] })] }))).toEqual([]) // within 1px
    expect(rulesOf(empty({ rails: [rail({ glyphs: [{ sel: 'a', centreX: 33.5 }, { sel: 'b', centreX: 34 }] })] }))).toEqual([])
  })
})

describe('R4 in a table', () => {
  it('lets two words of a cell of a document stand under each other, and still judges a button there', () => {
    const label = { sel: 'td', text: 'Front desk', chars: 10, words: 2, lines: 2, width: 77, fontSize: 13 }
    expect(rulesOf(empty({ labels: [{ ...label, control: false, cell: true }] }))).toEqual([])
    expect(rulesOf(empty({ labels: [{ ...label, control: true, cell: true }] }))).toEqual(['label-wraps'])
  })
})

describe('R8 toolbar-heights', () => {
  it('flags a declared toolbar whose controls differ in height, as an error', () => {
    expect(judge(empty({ toolbars: [{ sel: 'div.tb', kind: 'declared', heights: [52, 81, 50, 44, 36] }] }))).toEqual([
      { rule: 'toolbar-heights', selector: 'div.tb', detail: 'heights 52,81,50,44,36', severity: 'error' },
    ])
  })
  it('reports any other flex row only as a warning', () => {
    expect(judge(empty({ toolbars: [{ sel: 'div.row', kind: 'generic', heights: [20, 40, 20] }] }))[0]?.severity).toBe('warning')
  })
  it('compares only the controls of one sort in such a row: a field, a button and a round button have heights of their own', () => {
    expect(rulesOf(empty({ toolbars: [{ sel: 'div.k-row', kind: 'generic', heights: [28, 36, 32, 32], sorts: [2, 0, 3, 3] }] }))).toEqual([])
    expect(rulesOf(empty({ toolbars: [{ sel: 'div.k-row', kind: 'generic', heights: [28, 36, 32, 28], sorts: [2, 0, 3, 3] }] }))).toEqual(['toolbar-heights'])
  })
  it('lets equal heights (within 1px) through', () => {
    expect(rulesOf(empty({ toolbars: [{ sel: 'div.tb', kind: 'declared', heights: [32, 32, 33] }] }))).toEqual([])
  })
})

describe('R9 collapsed-stage', () => {
  it('flags a stage collapsed to nothing on a tall viewport', () => {
    expect(judge(empty({ stages: [{ sel: 'div.org-stage-main', height: 0 }] }))).toEqual([
      { rule: 'collapsed-stage', selector: 'div.org-stage-main', detail: 'height 0px < 120px', severity: 'error' },
    ])
  })
  it('lets a stage of 120px or more through, and does not judge a short viewport', () => {
    expect(rulesOf(empty({ stages: [{ sel: 'canvas', height: 120 }] }))).toEqual([])
    expect(rulesOf(empty({ viewport: { width: 1000, height: 500 }, stages: [{ sel: 'canvas', height: 0 }] }))).toEqual([])
  })
})

describe('R10 card-rows', () => {
  const card = (sel: string, height: number, nameTop: number) => ({ sel, top: 100, height, slots: { '.cname': nameTop, '.foot-row': 100 + height - 20 } })
  const grid = (cards: ReturnType<typeof card>[]) => ({ cardGrids: [{ card: '.grid > .card', rows: [{ cards }] }] })
  it('flags cards of different heights in one row, and slots that start at different y', () => {
    const found = judge(empty(grid([card('a', 118, 110), card('b', 160, 110), card('c', 166, 110)])))
    expect(found.map((f) => [f.rule, f.selector])).toEqual([
      ['card-rows', '.grid > .card'],
      ['card-rows', '.grid > .card .foot-row'],
    ])
    expect(found[0]?.detail).toBe('card heights 118/160/166')
    expect(rulesOf(empty(grid([card('a', 120, 110), card('b', 120, 140)])))).toEqual(['card-rows']) // .cname top differs
  })
  it('lets equal cards, and a row of one, through', () => {
    expect(rulesOf(empty(grid([card('a', 120, 110), card('b', 120, 110), card('c', 121, 110)])))).toEqual([])
    expect(rulesOf(empty(grid([card('a', 120, 110)])))).toEqual([])
  })
})

describe('R11 empty-bubble', () => {
  const bubble = { sel: 'div.lc-msg-body', text: '', hasMedia: false, paints: true }
  it('flags a text-less bubble that still paints', () => {
    expect(judge(empty({ bubbles: [bubble] }))).toEqual([{ rule: 'empty-bubble', selector: 'div.lc-msg-body', detail: 'bubble paints but holds no text', severity: 'error' }])
  })
  it('flags a message whose only text is its author label', () => {
    const msg = { sel: 'div.lc-msg', hasHead: true, rest: '', hasMedia: false }
    expect(judge(empty({ messages: [msg] }))).toEqual([{ rule: 'empty-bubble', selector: 'div.lc-msg', detail: 'message holds only its author label', severity: 'error' }])
  })
  it('lets a bubble with text, with media, or that paints nothing through', () => {
    expect(rulesOf(empty({ bubbles: [{ ...bubble, text: 'hi' }] }))).toEqual([])
    expect(rulesOf(empty({ bubbles: [{ ...bubble, hasMedia: true }] }))).toEqual([])
    expect(rulesOf(empty({ bubbles: [{ ...bubble, paints: false }] }))).toEqual([])
    expect(rulesOf(empty({ messages: [{ sel: 'div.lc-msg', hasHead: true, rest: 'Hello', hasMedia: false }] }))).toEqual([])
    expect(rulesOf(empty({ messages: [{ sel: 'div.lc-msg', hasHead: true, rest: '', hasMedia: true }] }))).toEqual([])
  })
})

describe('R12 raw-markdown', () => {
  const text = (t: string) => empty({ textNodes: [{ sel: 'div.note', text: t }] })
  it('flags heading hashes, table pipes and bold asterisks shown as text', () => {
    expect(rulesOf(text('# J2 run report'))).toEqual(['raw-markdown'])
    expect(rulesOf(text('| Agent | Turns |\n|---|---|'))).toEqual(['raw-markdown'])
    expect(rulesOf(text('Brief: **ship it** now'))).toEqual(['raw-markdown'])
  })
  it('lets ordinary prose, a hash tag and a single asterisk through', () => {
    expect(rulesOf(text('Pick #1 from the list'))).toEqual([])
    expect(rulesOf(text('#nospace'))).toEqual([])
    expect(rulesOf(text('2 * 3 = 6'))).toEqual([])
    expect(rawMarkdownOf('plain')).toBeNull()
  })
})

describe('R13 junk-text', () => {
  const text = (t: string) => empty({ textNodes: [{ sel: 'span.v', text: t }] })
  it('flags [object Object], a bare undefined/null/NaN/Infinity, and half-rendered numbers', () => {
    for (const t of ['[object Object] / [object Object]', 'undefined', 'null', 'NaN', 'Infinity', 'NaN%', '$NaN', 'Invalid Date', 'undefined / undefined']) {
      expect(rulesOf(text(t)), t).toEqual(['junk-text'])
    }
  })
  it('lets words that merely contain them through', () => {
    for (const t of ['Nullable fields', 'undefined behaviour is bad', 'Information', '$20 budget']) expect(rulesOf(text(t)), t).toEqual([])
    expect(junkOf('  null  ')).toBe('null')
    expect(junkOf('fine')).toBeNull()
  })
})

describe('R14 unclamped-long-text', () => {
  const long = { sel: 'div.atc-q', lines: 12, maxLines: 6, dataClamped: null, expanded: false }
  it('flags long text beyond its line limit', () => {
    expect(judge(empty({ longText: [long] }))).toEqual([{ rule: 'unclamped-long-text', selector: 'div.atc-q', detail: '12 lines > limit 6', severity: 'error' }])
  })
  it('lets text within the limit, and a text the reader expanded, through', () => {
    expect(rulesOf(empty({ longText: [{ ...long, lines: 6 }] }))).toEqual([])
    expect(rulesOf(empty({ longText: [{ ...long, dataClamped: 'false', expanded: true }] }))).toEqual([])
  })
  it('does not accept data-clamped=false on its own, or an expanded section with no data-clamped', () => {
    expect(rulesOf(empty({ longText: [{ ...long, dataClamped: 'false', expanded: false }] }))).toEqual(['unclamped-long-text'])
    expect(rulesOf(empty({ longText: [{ ...long, dataClamped: null, expanded: true }] }))).toEqual(['unclamped-long-text'])
  })
})

describe('R15 min-font', () => {
  const tiny = { sel: 'button.ctx-or', text: 'or pick a project', fontSize: 7 }
  it('flags text under 11px (the 7px "or pick a project" button)', () => {
    expect(judge(empty({ smallText: [tiny] }))).toEqual([{ rule: 'min-font', selector: 'button.ctx-or', detail: '7px < 11px: "or pick a project"', severity: 'error' }])
  })
  it('lets 11px and larger through', () => {
    expect(rulesOf(empty({ smallText: [{ ...tiny, fontSize: 11 }] }))).toEqual([])
    expect(rulesOf(empty({ smallText: [{ ...tiny, fontSize: 12.5 }] }))).toEqual([])
    expect(rulesOf(empty({ smallText: [{ ...tiny, fontSize: 10.9 }] }))).toEqual(['min-font'])
  })
})

describe('R16 unexpected-hscroll', () => {
  const chips = { sel: 'div.chat-chips', scrollWidth: 640, clientWidth: 300, allowedBy: null }
  it('flags a visible element that scrolls sideways and is not on the allow-list', () => {
    expect(judge(empty({ hscrollers: [chips] }))).toEqual([
      { rule: 'unexpected-hscroll', selector: 'div.chat-chips', detail: 'scrolls sideways: scrollWidth 640 > clientWidth 300', severity: 'error' },
    ])
  })
  it('lets an element the allow-list names through (a code block, a table wrapper, the tab strip)', () => {
    expect(rulesOf(empty({ hscrollers: [{ ...chips, sel: 'pre.md-pre', allowedBy: 'pre, .md-pre' }] }))).toEqual([])
  })
  it('lets content that fits, or is one pixel over (rounding), through', () => {
    expect(rulesOf(empty({ hscrollers: [{ ...chips, scrollWidth: 300 }] }))).toEqual([])
    expect(rulesOf(empty({ hscrollers: [{ ...chips, scrollWidth: 301 }] }))).toEqual([])
    expect(rulesOf(empty({ hscrollers: [{ ...chips, scrollWidth: 302 }] }))).toEqual(['unexpected-hscroll'])
  })
  it('the allow-list names a reason for every entry and has no catch-all selector', () => {
    expect(config.hscrollers.length).toBeGreaterThan(0)
    const broad = ['*', 'div', 'span', 'section', 'ul', 'ol', 'li', 'main', 'body', 'html', 'a', 'button']
    for (const a of config.hscrollers) {
      expect(a.reason.trim().length, a.selector).toBeGreaterThan(20)
      for (const part of a.selector.split(',').map((x) => x.trim())) expect(broad, a.selector).not.toContain(part)
    }
  })
})

describe('R17 clipped-top', () => {
  const head = { sel: 'h1', top: -11.6, containerTop: 0, container: 'div.start' }
  it('flags a box that starts above the top of its scroll container, with how far and where', () => {
    expect(judge(empty({ clippedTop: [head] }))).toEqual([
      { rule: 'clipped-top', selector: 'h1', detail: 'top -11.6 is 11.6px above the top of div.start (0) at scrollTop 0: it cannot be scrolled to', severity: 'error' },
    ])
  })
  it('names the page when no scroller holds the box', () => {
    expect(judge(empty({ clippedTop: [{ ...head, sel: 'div.hero', top: -40, container: 'page' }] }))[0]!.detail).toBe('top -40 is 40.0px above the top of page (0) at scrollTop 0: it cannot be scrolled to')
  })
  it('lets a box at the top, or one pixel above it (rounding), through, and flags anything beyond that', () => {
    expect(rulesOf(empty({ clippedTop: [{ ...head, top: 0 }] }))).toEqual([])
    expect(rulesOf(empty({ clippedTop: [{ ...head, top: -1 }] }))).toEqual([])
    expect(rulesOf(empty({ clippedTop: [{ ...head, top: -1.1 }] }))).toEqual(['clipped-top'])
  })
  it('the tolerance is the one config.mjs names', () => {
    expect(config.thresholds.clipTopTolerance).toBe(1)
  })
})

describe('R18 field-edge', () => {
  // the faint edge issue 155 measured: --border2 (#d3cec4) on the white box, light theme: 1.57:1
  const faint = { sel: 'textarea.lc-area', edge: 'rgb(211, 206, 196)', edgeWidth: 1, edgeStyle: 'solid', fill: 'rgb(255, 255, 255)', behind: 'rgb(248, 246, 242)' }
  const strong = { ...faint, edge: 'rgb(125, 128, 122)' }
  it('flags an edge under 3:1 against what is behind the box, and against its own fill, with the numbers', () => {
    expect(judge(empty({ fieldBoxes: [faint] }))).toEqual([
      { rule: 'field-edge', selector: 'textarea.lc-area', detail: 'its edge rgb(211, 206, 196) is 1.45:1 against what is behind it rgb(248, 246, 242), under 3:1', severity: 'error' },
      { rule: 'field-edge', selector: 'textarea.lc-area', detail: 'its edge rgb(211, 206, 196) is 1.57:1 against its own fill rgb(255, 255, 255), under 3:1', severity: 'error' },
    ])
  })
  it('flags the dark theme the same way (issue 155: 1.48:1 on the fill)', () => {
    const dark = { ...faint, edge: 'rgb(60, 56, 48)', fill: 'rgb(29, 27, 22)', behind: 'rgb(33, 31, 25)' }
    expect(judge(empty({ fieldBoxes: [dark] })).map((f) => f.detail.replace(/ rgb.*/, ''))).toEqual(['its edge', 'its edge'])
    expect(judge(empty({ fieldBoxes: [dark] }))[1]!.detail).toContain('1.48:1 against its own fill')
  })
  it('lets an edge of 3:1 or more through, and judges only what is there (no fill of its own, nothing behind)', () => {
    expect(rulesOf(empty({ fieldBoxes: [strong] }))).toEqual([])
    expect(rulesOf(empty({ fieldBoxes: [{ ...faint, fill: null, behind: 'rgb(255, 255, 255)' }] }))).toEqual(['field-edge'])
    expect(rulesOf(empty({ fieldBoxes: [{ ...strong, fill: null, behind: null }] }))).toEqual([])
  })
  it('flags a box with no border at all, and a colour it cannot read (a check that guesses is not a check)', () => {
    expect(judge(empty({ fieldBoxes: [{ ...strong, edgeWidth: 0 }] }))).toEqual([{ rule: 'field-edge', selector: 'textarea.lc-area', detail: 'has no visible edge: nothing tells the writer where to type', severity: 'error' }])
    expect(rulesOf(empty({ fieldBoxes: [{ ...strong, edgeStyle: 'none' }] }))).toEqual(['field-edge'])
    expect(judge(empty({ fieldBoxes: [{ ...strong, behind: 'color(srgb 0.1 0.1 0.1)' }] }))[0]!.detail).toContain('cannot read the colour')
  })
  it('the bar is the one config.mjs names, and the boxes are the ones D576 lists', () => {
    expect(config.thresholds.fieldEdgeContrast).toBe(3)
    expect(config.fieldBoxes).toEqual(['.ch-write', '.rq'])
  })
})

describe('contrastRatio (the one WCAG helper: the audit and the token test both use it)', () => {
  it('is 21 for black on white, 1 for a colour on itself, and the same whichever way round', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#7d807a', '#7d807a')).toBeCloseTo(1, 5)
    expect(contrastRatio('#ffffff', '#767676')).toBeCloseTo(4.54, 2)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })
  it('reads hex, short hex, rgb() and rgba(), and says null for what it cannot read', () => {
    expect(parseColour('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseColour('#1f2421')).toEqual({ r: 31, g: 36, b: 33, a: 1 })
    expect(parseColour('rgb(1, 2, 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 })
    expect(parseColour('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 })
    expect(parseColour('rgb(1 2 3 / 50%)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 })
    expect(parseColour('color(srgb 1 1 1)')).toBeNull()
    expect(parseColour('var(--x)')).toBeNull()
    expect(contrastRatio('var(--x)', '#fff')).toBeNull()
  })
})

describe('the baseline: debt can only shrink', () => {
  const entry = { route: '/vault', rule: 'junk-text', selector: 'span.crumb', reason: 'crumb prints an object', task: 'Q-JUNK' }
  const found = (over: Partial<Finding> = {}): Finding => ({ rule: 'junk-text', selector: 'span.crumb', detail: '', severity: 'error', route: '/vault', ...over })
  it('subtracts an accepted finding and keeps a new one', () => {
    const r = applyBaseline([found(), found({ selector: 'span.other' })], [entry], ['/vault'])
    expect(r.accepted.map((f) => f.selector)).toEqual(['span.crumb'])
    expect(r.fresh.map((f) => f.selector)).toEqual(['span.other'])
    expect(r.stale).toEqual([])
  })
  it('reports an entry that no longer fires as stale, but only for a route this run audited', () => {
    expect(applyBaseline([], [entry], ['/vault']).stale).toEqual([entry])
    expect(applyBaseline([], [entry], ['/library']).stale).toEqual([])
  })
  it('matches on route, rule and selector together', () => {
    expect(applyBaseline([found({ route: '/library' })], [entry], ['/vault', '/library']).fresh).toHaveLength(1)
    expect(applyBaseline([found({ rule: 'raw-markdown' })], [entry], ['/vault']).fresh).toHaveLength(1)
  })
  it('never accepts a write, an unmapped read, or hides behind a warning', () => {
    const write = found({ rule: 'non-get-request', selector: 'POST /api/x' })
    const r = applyBaseline([write], [{ ...entry, rule: 'non-get-request', selector: 'POST /api/x' }], ['/vault'])
    expect(r.fresh).toEqual([write])
    expect(applyBaseline([found({ severity: 'warning' })], [], ['/vault']).fresh).toEqual([])
  })
})
