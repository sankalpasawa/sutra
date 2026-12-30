// The judgement. Pure functions over the plain records page-audit.mjs collects: no DOM, no Chrome, no I/O, so each rule
// is unit-tested with a violating and a compliant hand-made record (src/__tests__/layout-rules.test.ts) and proven
// again against a real browser by selftest.mjs. A finding is { rule, selector, detail, severity }.

import defaultConfig from './config.mjs'

export const RULE_IDS = [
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
]

const finding = (rule, selector, detail, severity = 'error') => ({ rule, selector, detail, severity })
const spread = (nums) => (nums.length ? Math.max(...nums) - Math.min(...nums) : 0)

/** The colour a CSS colour string stands for, as { r, g, b, a } (0-255, a 0-1), or null when it is not one this audit reads. Reads what Chrome's computed
 *  style gives back for a hex token (`rgb(125, 128, 122)`, `rgba(...)`) and a plain `#rrggbb` / `#rgb` (a token as written in tokens.css). */
export function parseColour(text) {
  const t = String(text).trim().toLowerCase()
  let m = /^#([0-9a-f]{3})$/.exec(t)
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16), a: 1 }
  m = /^#([0-9a-f]{6})$/.exec(t)
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: 1 }
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d+(?:\.\d+)?%?))?\s*\)$/.exec(t)
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a }
  }
  return null
}

const luminance = ({ r, g, b }) => {
  const lin = (v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** The WCAG 2.x contrast ratio of two opaque colours (1 to 21), or null when either is not a colour parseColour reads. The ONE implementation: the layout audit's
 *  R18 judges rendered colours with it and src/__tests__/field-edge.test.ts judges the tokens with it. */
export function contrastRatio(a, b) {
  const x = parseColour(a)
  const y = parseColour(b)
  if (!x || !y) return null
  const hi = Math.max(luminance(x), luminance(y))
  const lo = Math.min(luminance(x), luminance(y))
  return (hi + 0.05) / (lo + 0.05)
}

// Text that must never reach the screen. `exact` is the whole text node; `contains` is anywhere in it.
const JUNK_EXACT = ['undefined', 'null', 'NaN', 'Infinity']
const JUNK_CONTAINS = ['[object Object]', 'NaN%', '$NaN', 'Invalid Date', 'undefined / undefined']

/** The junk found in one piece of visible text, or null. */
export function junkOf(text) {
  const t = text.trim()
  if (JUNK_EXACT.includes(t)) return t
  return JUNK_CONTAINS.find((j) => t.includes(j)) ?? null
}

/** The raw-markdown marker found in one piece of visible text, or null. */
export function rawMarkdownOf(text) {
  if (/^#{1,6} \S/m.test(text)) return 'heading hashes'
  if (/\|[-: ]{3,}\|/.test(text)) return 'table pipes'
  if (/\*\*[^*\n]+\*\*/.test(text)) return 'bold asterisks'
  return null
}

const RULE_FUNCTIONS = {
  // R1: the page itself scrolls sideways
  'page-hscroll': (rec, cfg) =>
    rec.docScrollWidth <= rec.viewport.width + cfg.thresholds.pageScrollTolerance
      ? []
      : [finding('page-hscroll', 'html', `scrollWidth ${rec.docScrollWidth} > ${rec.viewport.width}`)],

  // R2: a box clips its own content sideways, and it is not an intentional ellipsis
  'clipped-x': (rec, cfg) =>
    rec.clip
      .filter((c) => c.scrollWidth - c.clientWidth > cfg.thresholds.clipTolerance && c.textOverflow !== 'ellipsis')
      .map((c) => finding('clipped-x', c.sel, `scrollWidth ${c.scrollWidth} > clientWidth ${c.clientWidth}`)),

  // R3: a box pokes out of the viewport, unless it is fixed or sits inside something that scrolls sideways
  'past-viewport': (rec, cfg) =>
    rec.boxes
      .filter((b) => b.right > rec.viewport.width + cfg.thresholds.viewportTolerance && b.position !== 'fixed' && !b.inHScroller)
      .map((b) => finding('past-viewport', b.sel, `right ${Math.round(b.right)} > ${rec.viewport.width}`)),

  // R4: a short label (<= 40 chars) never spans two lines: any label inside a control (button, a.btn, tab, summary), or a plain label of
  // <= 2 words
  'label-wraps': (rec, cfg) =>
    rec.labels
      .filter((l) => l.chars <= cfg.thresholds.label.maxChars && (l.control || (!l.cell && l.words <= cfg.thresholds.label.maxWords)) && l.lines > cfg.thresholds.label.maxLines)
      .map((l) => finding('label-wraps', l.sel, `"${l.text}" in ${l.lines} lines, width ${Math.round(l.width)}px`)),

  // R5: text over 3+ lines needs a column of at least 8em
  'narrow-column': (rec, cfg) =>
    rec.labels
      .filter((l) => l.lines >= cfg.thresholds.narrow.minLines && l.width < l.fontSize * cfg.thresholds.narrow.minEm)
      .map((l) => finding('narrow-column', l.sel, `${l.lines} lines at ${Math.round(l.width)}px (${(l.width / l.fontSize).toFixed(1)}em) "${l.text.slice(0, 30)}"`)),

  // R6: an icon and its single-line label share one centre line
  'icon-label-centre': (rec, cfg) =>
    rec.iconRows
      .filter((i) => i.singleLine && Math.abs(i.svgCentre - i.textCentre) > cfg.thresholds.iconCentre)
      .map((i) => finding('icon-label-centre', i.sel, `centres differ by ${Math.abs(i.svgCentre - i.textCentre).toFixed(1)}px`)),

  // R7: the rail's children share one x-centre, and every badge sits inside the rail without covering its glyph
  rail: (rec, cfg) => {
    const out = []
    for (const rail of rec.rails) {
      const xs = rail.children.map((c) => c.centreX)
      if (spread(xs) > cfg.thresholds.railCentre) out.push(finding('rail', rail.sel, `x centres ${xs.join(',')}`))
      // the icons themselves, however deep: an aligned row can still hold one shifted glyph
      const gx = rail.glyphs.map((g) => g.centreX)
      if (spread(gx) > cfg.thresholds.railCentre) {
        const mid = gx.slice().sort((a, b) => a - b)[Math.floor(gx.length / 2)]
        const off = rail.glyphs.filter((g) => Math.abs(g.centreX - mid) > cfg.thresholds.railCentre)
        out.push(finding('rail', off[0].sel, `glyph x centres ${gx.join(',')} (off the common line: ${off.map((g) => g.sel).join(', ')})`))
      }
      for (const b of rail.badges) {
        const inside = b.box.left >= rail.box.left && b.box.right <= rail.box.right && b.box.top >= rail.box.top && b.box.bottom <= rail.box.bottom
        if (!inside) {
          out.push(finding('rail', b.sel, `badge ${Math.round(b.box.left)}..${Math.round(b.box.right)} outside rail ${Math.round(rail.box.left)}..${Math.round(rail.box.right)}`))
          continue
        }
        if (b.glyph) {
          const cx = (b.box.left + b.box.right) / 2
          const cy = (b.box.top + b.box.bottom) / 2
          if (cx >= b.glyph.left && cx <= b.glyph.right && cy >= b.glyph.top && cy <= b.glyph.bottom) out.push(finding('rail', b.sel, 'badge centre is on top of its glyph'))
        }
      }
    }
    return out
  },

  // R8: controls in one toolbar are one height (a declared toolbar is an error; any other flex row is a warning). In a row of the kit a field, a button, a small round
  // button and a switch each have a height of their own and share a centre line, so there the controls of one sort are compared with each other
  'toolbar-heights': (rec, cfg) =>
    rec.toolbars
      .filter((t) => (t.sorts ? [...new Set(t.sorts)].map((s) => t.heights.filter((_, i) => t.sorts[i] === s)) : [t.heights]).some((same) => spread(same) > cfg.thresholds.toolbarHeight))
      .map((t) => finding('toolbar-heights', t.sel, `heights ${t.heights.join(',')}`, t.kind === 'declared' ? 'error' : 'warning')),

  // R9: a stage is not collapsed (only judged on a viewport tall enough to have room)
  'collapsed-stage': (rec, cfg) =>
    rec.viewport.height < cfg.thresholds.minViewportHeight
      ? []
      : rec.stages.filter((s) => s.height < cfg.thresholds.minStageHeight).map((s) => finding('collapsed-stage', s.sel, `height ${Math.round(s.height)}px < ${cfg.thresholds.minStageHeight}px`)),

  // R10: cards in one visual row are one height and their slots start at one y
  'card-rows': (rec, cfg) => {
    const out = []
    for (const grid of rec.cardGrids) {
      for (const row of grid.rows) {
        if (row.cards.length < 2) continue
        const heights = row.cards.map((c) => c.height)
        if (spread(heights) > cfg.thresholds.cardHeight) out.push(finding('card-rows', grid.card, `card heights ${heights.join('/')}`))
        const slotNames = new Set(row.cards.flatMap((c) => Object.keys(c.slots)))
        for (const slot of slotNames) {
          const tops = row.cards.map((c) => c.slots[slot]).filter((t) => t !== null && t !== undefined)
          if (spread(tops) > cfg.thresholds.cardSlotTop) out.push(finding('card-rows', `${grid.card} ${slot}`, `slot tops ${tops.join('/')}`))
        }
      }
    }
    return out
  },

  // R11: no text-less bubble that still paints, and no chat message that is only its author label
  'empty-bubble': (rec) => [
    ...rec.bubbles.filter((b) => b.text === '' && !b.hasMedia && b.paints).map((b) => finding('empty-bubble', b.sel, 'bubble paints but holds no text')),
    ...rec.messages.filter((m) => m.hasHead && m.rest === '' && !m.hasMedia).map((m) => finding('empty-bubble', m.sel, 'message holds only its author label')),
  ],

  // R12: markdown that was never rendered
  'raw-markdown': (rec) =>
    rec.textNodes.flatMap((t) => {
      const hit = rawMarkdownOf(t.text)
      return hit ? [finding('raw-markdown', t.sel, `${hit} visible as text: "${t.text.slice(0, 40)}"`)] : []
    }),

  // R13: literal junk (`[object Object]`, `undefined`, `NaN%`, ...)
  'junk-text': (rec) =>
    rec.textNodes.flatMap((t) => {
      const hit = junkOf(t.text)
      return hit ? [finding('junk-text', t.sel, `"${hit}" in "${t.text.slice(0, 40)}"`)] : []
    }),

  // R14: long text is clamped to its line limit unless the reader expanded it
  'unclamped-long-text': (rec) =>
    rec.longText
      .filter((l) => l.lines > l.maxLines && !(l.dataClamped === 'false' && l.expanded))
      .map((l) => finding('unclamped-long-text', l.sel, `${Math.round(l.lines)} lines > limit ${l.maxLines}`)),

  // R15: no text too small to read (the 7px "or pick a project" button)
  'min-font': (rec, cfg) =>
    rec.smallText
      .filter((t) => t.fontSize < cfg.thresholds.minFontPx)
      .map((t) => finding('min-font', t.sel, `${t.fontSize}px < ${cfg.thresholds.minFontPx}px: "${t.text}"`)),

  // R16: a visible element scrolls sideways (overflow-x auto|scroll, content wider than its box) and is not one config.mjs `hscrollers`
  // lists as meant to. The collector marks the listed ones (`allowedBy`), so the audit's other rules can stay silent about them.
  'unexpected-hscroll': (rec, cfg) =>
    rec.hscrollers
      .filter((h) => h.allowedBy === null && h.scrollWidth - h.clientWidth > cfg.thresholds.hscrollTolerance)
      .map((h) => finding('unexpected-hscroll', h.sel, `scrolls sideways: scrollWidth ${h.scrollWidth} > clientWidth ${h.clientWidth}`)),

  // R17: a visible box starts above the top of the scroll container (or the page) that holds it, at scrollTop 0: nothing can scroll it into view.
  // The collector reports the outermost box of each clipped group and exempts fixed boxes; the tolerance is sub-pixel rounding.
  'clipped-top': (rec, cfg) =>
    rec.clippedTop
      .filter((c) => c.containerTop - c.top > cfg.thresholds.clipTopTolerance)
      .map((c) => finding('clipped-top', c.sel, `top ${c.top} is ${(c.containerTop - c.top).toFixed(1)}px above the top of ${c.container} (${c.containerTop}) at scrollTop 0: it cannot be scrolled to`)),

  // R18: the resting edge of a box a message is written in (config.mjs `fieldBoxes`) is told apart from what is behind it and from what fills it, 3:1 or more
  // (WCAG 1.4.11, D576). The collector leaves out a box that has the focus (its edge turns to the accent then) and gives `behind` null when no ancestor paints.
  'field-edge': (rec, cfg) =>
    rec.fieldBoxes.flatMap((f) => {
      if (!(f.edgeWidth > 0) || f.edgeStyle === 'none') return [finding('field-edge', f.sel, 'has no visible edge: nothing tells the writer where to type')]
      const need = cfg.thresholds.fieldEdgeContrast
      const out = []
      for (const [what, colour] of [['what is behind it', f.behind], ['its own fill', f.fill]]) {
        if (colour === null) continue
        const seen = parseColour(colour)
        if (seen && seen.a < 0.99) continue // a see-through fill paints nothing of its own: what is behind it is judged
        const ratio = contrastRatio(f.edge, colour)
        if (ratio === null) out.push(finding('field-edge', f.sel, `cannot read the colour ${JSON.stringify(f.edge)} or ${JSON.stringify(colour)}`))
        else if (ratio < need) out.push(finding('field-edge', f.sel, `its edge ${f.edge} is ${ratio.toFixed(2)}:1 against ${what} ${colour}, under ${need}:1`))
      }
      return out
    }),
}

/** Every finding of every rule over one page's records. */
export function judge(records, cfg = defaultConfig) {
  return RULE_IDS.flatMap((id) => RULE_FUNCTIONS[id](records, cfg))
}

/** Findings the baseline accepts today, and the baseline entries that no longer fire.
 *  `findings` carry `route`. A baseline entry is { route, rule, selector, reason, task }; it only counts as stale when its
 *  route was audited in this run (a partial run says nothing about the routes it skipped). Harness findings
 *  (`non-get-request`, `unmapped-read`) are never accepted: a page that writes is a bug, not debt. Warnings are not
 *  baselined; they never fail a run. */
export function applyBaseline(findings, baseline, auditedRoutes) {
  const key = (f) => `${f.route}\u0000${f.rule}\u0000${f.selector}`
  const accepted = new Set(baseline.map(key))
  const fired = new Set()
  const fresh = []
  const kept = []
  for (const f of findings) {
    if (f.severity === 'warning') continue
    if (RULE_IDS.includes(f.rule) && accepted.has(key(f))) {
      fired.add(key(f))
      kept.push(f)
    } else {
      fresh.push(f)
    }
  }
  const stale = baseline.filter((b) => auditedRoutes.includes(b.route) && !fired.has(key(b)))
  return { fresh, accepted: kept, stale }
}
