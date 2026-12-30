// The collector. `collect(cfg)` runs INSIDE the page (it is shipped as source text over CDP, so it must not
// reference anything outside its own body) and returns plain MEASUREMENT records: boxes, line counts, centres,
// heights, visible text. It never judges: every threshold lives in rules.mjs / config.mjs, so a rule can be tested
// with hand-made records and the collector can stay dumb. It is read-only: it measures, it never clicks or types.
//
// Hard-won measurement rules (see the probe notes in the F14 brief):
//   - the lines of a node are counted from the text that flows in its own column: its own text nodes and those of the inline boxes inside it; block children
//     sitting side by side are not "lines";
//   - a scroll container (overflow auto/scroll that really scrolls) exempts what is inside it;
//   - raw JSON may legitimately contain `null`: pre/code/textarea/input/[data-raw] are not text for the junk rules;
//   - sr-only boxes are not on screen for a sighted reader: they are skipped everywhere.

export function collect(cfg) {
  const round = (n) => Math.round(n * 10) / 10
  const vw = window.innerWidth
  const vh = window.innerHeight
  const root = document.documentElement

  const hasBox = (el) => el.getClientRects().length > 0
  const visible = (el) => {
    if (!hasBox(el)) return false
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
  }
  const srOnly = (el) => {
    if (el.closest(cfg.srOnly)) return true
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return cs.position === 'absolute' && r.width <= 1 && r.height <= 1 && cs.overflow === 'hidden'
  }
  const sel = (el) => {
    const id = el.id ? '#' + el.id : ''
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
    return el.tagName.toLowerCase() + id + cls
  }
  const box = (r) => ({ left: round(r.left), right: round(r.right), top: round(r.top), bottom: round(r.bottom) })
  const inHScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX
      if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true
    }
    return false
  }
  // the right edge of `el` as a reader can see it: an ancestor that clips (overflow hidden/clip, or a scroller) cuts the box off
  // at its own edge, so a graph panned past the pane is not "past the viewport" while the pane itself fits
  const visibleRight = (el, right) => {
    let r = right
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX
      if (o === 'hidden' || o === 'clip' || o === 'auto' || o === 'scroll') r = Math.min(r, p.getBoundingClientRect().right)
    }
    return r
  }
  const ownText = (el) =>
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.nodeValue)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  // the text nodes that flow in the element's own column: its own, and those of the inline boxes inside it (`<p><b>Asha has a question.</b> <span>...</span></p>`
  // is one paragraph; a block child has a column of its own and is judged for itself)
  const flowNodes = (el) => {
    const out = []
    for (const n of el.childNodes) {
      if (n.nodeType === 3) out.push(n)
      else if (n.nodeType === 1 && !/^(svg|script|style)$/i.test(n.tagName) && getComputedStyle(n).display === 'inline') out.push(...flowNodes(n))
    }
    return out
  }
  const flowText = (el) =>
    flowNodes(el)
      .map((n) => n.nodeValue)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  // distinct line tops of an element's flowing text
  const ownLines = (el) => {
    const tops = []
    for (const n of flowNodes(el)) {
      if (!n.nodeValue.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) if (r.width > 0 && !tops.some((t) => Math.abs(t - r.top) < 4)) tops.push(r.top)
    }
    return tops.length
  }
  // a badge, a tooltip, a dot: pinned over its parent, not part of the row's text, so never "the label"
  const outOfFlow = (el) => {
    const p = getComputedStyle(el).position
    return p === 'absolute' || p === 'fixed'
  }
  // a caption: a <label> that wraps no control. It sits beside the controls it names and is not one of them.
  const isCaption = (el) => el.matches('label') && !el.querySelector('input, select, textarea, button')
  const isFlexRow = (cs) => (cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.startsWith('row')

  // R17 measures every box at scrollTop 0, the way a page is when it opens: a steps.mjs click may have scrolled a pane to reach its target
  window.scrollTo(0, 0)
  for (const el of document.body.querySelectorAll('*')) {
    if (el.scrollTop !== 0 && /^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) el.scrollTop = 0
  }

  const rec = {
    viewport: { width: vw, height: vh },
    docScrollWidth: root.scrollWidth,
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
  }

  const all = Array.from(document.body.querySelectorAll('*')).filter((e) => !/^(script|style|noscript|meta|link)$/i.test(e.tagName) && visible(e) && !srOnly(e))
  for (const el of all) {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()

    // R2: a box that clips its own content sideways (an intentional ellipsis is reported so the rule can exempt it). A text field is no such box: its text moves with the caret
    if (!el.matches('input, textarea') && (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.clientWidth > 0) {
      rec.clip.push({ sel: sel(el), overflowX: cs.overflowX, textOverflow: cs.textOverflow, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth })
    }
    // R16: a box that scrolls sideways (overflow-x auto|scroll with content wider than the box); the allow-list names the ones meant to
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.clientWidth > 0 && el.scrollWidth > el.clientWidth) {
      const allowed = (cfg.hscrollers || []).find((a) => el.matches(a.selector))
      rec.hscrollers.push({ sel: sel(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, allowedBy: allowed ? allowed.selector : null })
    }
    // R3: a box that pokes out of the viewport (prefilter only; the rule applies the tolerance)
    const right = r.right > vw ? visibleRight(el, r.right) : r.right
    if (right > vw) rec.boxes.push({ sel: sel(el), right: round(right), position: cs.position, inHScroller: inHScroller(el) })

    // R4/R5: text that wraps (an element with 2+ lines of the text that flows in its own column, inline children included; an inline box has no column of its own)
    const own = ownText(el)
    const flow = flowText(el)
    if (flow && cs.display !== 'inline') {
      // `white-space: pre` keeps the author's own line breaks and never wraps (a line-number gutter is one number per line): not wrapped text
      const lines = cs.whiteSpace === 'pre' ? 1 : ownLines(el)
      if (lines >= 2) {
        rec.labels.push({ sel: sel(el), text: flow.slice(0, 80), chars: flow.length, words: flow.split(/\s+/).length, lines, width: round(r.width), fontSize: parseFloat(cs.fontSize) || 14, control: !!el.closest(cfg.controls) && !el.matches(cfg.saidUnder), cell: el.matches(cfg.cells) })
      }
    }

    // R15: text too small to read. An element with its own text node, not inside svg (svg text scales with its viewBox),
    // not sr-only (the filter above), not font-size:0 (a hiding trick)
    if (own && !el.closest('svg')) {
      const fontSize = parseFloat(cs.fontSize)
      if (fontSize > 0) rec.smallText.push({ sel: sel(el), text: own.slice(0, 40), fontSize: round(fontSize) })
    }

    // R6: icon and label in one single-line flex row
    if (isFlexRow(cs)) {
      const svg = Array.from(el.children).find((c) => c.tagName.toLowerCase() === 'svg' && visible(c)) // a narrow window can take the icon away
      if (svg) {
        const sr = svg.getBoundingClientRect()
        let tr = null
        for (const n of el.childNodes) {
          if (n.nodeType === 3 && n.nodeValue.trim()) {
            const range = document.createRange()
            range.selectNodeContents(n)
            const rr = range.getBoundingClientRect()
            if (rr.width > 0) tr = rr
          } else if (n.nodeType === 1 && n !== svg && (n.textContent || '').trim() && visible(n) && !outOfFlow(n)) {
            tr = n.getBoundingClientRect()
          }
          if (tr) break
        }
        if (tr) {
          const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.2
          rec.iconRows.push({ sel: sel(el), svgCentre: round(sr.top + sr.height / 2), textCentre: round(tr.top + tr.height / 2), singleLine: tr.height < lineHeight * 1.6 })
        }
      }
    }

    // R8 (generic): any other flex row with several controls; `sorts` says of which sort each one is, so that only equals are compared
    if (isFlexRow(cs) && !el.matches(cfg.toolbar.container)) {
      const ctl = Array.from(el.children).filter((c) => visible(c) && !isCaption(c) && (c.matches(cfg.toolbar.genericControl) || c.matches(cfg.toolbar.control)))
      if (ctl.length >= cfg.toolbar.minGenericControls) {
        rec.toolbars.push({ sel: sel(el), kind: 'generic', heights: ctl.map((c) => round(c.getBoundingClientRect().height)), sorts: ctl.map((c) => cfg.toolbar.sorts.findIndex((s) => c.matches(s))) })
      }
    }
  }

  // R17: a visible box whose top edge is above the top of the scroll container that holds it, at scrollTop 0: content that cannot be scrolled to
  // (a column centred with plain `justify-content: center` inside a scroller that is shorter than it). The container is the nearest ancestor that
  // scrolls vertically (`overflow-y: auto|scroll`), or the page. An absolutely positioned box is held by its containing block, not by its parent chain,
  // and a fixed box by the viewport (never clipped by a scroller), so those are walked the way CSS clips them.
  {
    const styleOf = new Map()
    const cstyle = (e) => {
      let c = styleOf.get(e)
      if (!c) {
        c = getComputedStyle(e)
        styleOf.set(e, c)
      }
      return c
    }
    const holderOf = (el) => {
      let cur = el
      for (;;) {
        const p = cstyle(cur).position
        if (p === 'fixed') return 'fixed'
        let up = cur.parentElement
        if (p === 'absolute') up = cur.offsetParent
        if (!up || up === document.body || up === root) return null // the page
        if (/^(auto|scroll)$/.test(cstyle(up).overflowY)) return up
        cur = up
      }
    }
    const tolerance = cfg.thresholds.clipTopTolerance ?? 1
    const clipped = new Map()
    for (const el of all) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
      const holder = holderOf(el)
      if (holder === 'fixed') continue
      const top = el.getBoundingClientRect().top
      const edge = holder ? holder.getBoundingClientRect().top + holder.clientTop : 0
      if (top < edge - tolerance) clipped.set(el, { sel: sel(el), top: round(top), containerTop: round(edge), container: holder ? sel(holder) : 'page' })
    }
    // only the outermost box of a clipped group: its children are cut off with it
    for (const [el, c] of clipped) if (!clipped.has(el.parentElement)) rec.clippedTop.push(c)
  }

  // R8 (declared): every control inside one declared toolbar
  for (const tb of document.querySelectorAll(cfg.toolbar.container)) {
    if (!visible(tb) || srOnly(tb)) continue
    const ctl = Array.from(tb.querySelectorAll(cfg.toolbar.control)).filter(visible)
    if (ctl.length >= 2) rec.toolbars.push({ sel: sel(tb), kind: 'declared', heights: ctl.map((c) => round(c.getBoundingClientRect().height)) })
  }

  // R7: the collapsed rail
  for (const rail of document.querySelectorAll(cfg.rail.container)) {
    if (!visible(rail) || srOnly(rail)) continue
    const children = Array.from(rail.children).filter(visible)
    rec.rails.push({
      sel: sel(rail),
      box: box(rail.getBoundingClientRect()),
      children: children.map((c) => {
        const cr = c.getBoundingClientRect()
        return { sel: sel(c), centreX: round(cr.left + cr.width / 2) }
      }),
      // every glyph in the rail, however deep: the owner's bug was one icon shifted inside an aligned row
      glyphs: Array.from(rail.querySelectorAll('svg'))
        .filter((g) => visible(g) && !srOnly(g) && !g.closest(cfg.rail.badge))
        .map((g) => {
          const gr = g.getBoundingClientRect()
          return { sel: sel(g.parentElement ?? g), centreX: round(gr.left + gr.width / 2) }
        }),
      badges: Array.from(rail.querySelectorAll(cfg.rail.badge))
        .filter(visible)
        .map((b) => {
          // the glyph the badge belongs to is the one in its own anchor, not the first svg of whatever rail child holds it
          const anchor = b.closest(cfg.rail.anchor)
          const owner = anchor ?? children.find((c) => c.contains(b))
          const glyph = owner ? owner.querySelector('svg') : null
          return { sel: sel(b), box: box(b.getBoundingClientRect()), glyph: glyph ? box(glyph.getBoundingClientRect()) : null }
        }),
    })
  }

  // R9: stages that must not collapse (a box that exists but is 0px tall still has a client rect)
  const seen = new Set()
  for (const s of cfg.stages) {
    for (const el of document.querySelectorAll(s)) {
      if (seen.has(el) || !hasBox(el) || srOnly(el)) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') continue
      seen.add(el)
      rec.stages.push({ sel: sel(el), height: round(el.getBoundingClientRect().height) })
    }
  }

  // R10: card grids, grouped into visual rows
  for (const grid of cfg.cardGrids) {
    const cards = Array.from(document.querySelectorAll(grid.card)).filter((c) => visible(c) && !srOnly(c))
    const measured = cards
      .map((c) => {
        const r = c.getBoundingClientRect()
        const slots = {}
        for (const slot of grid.slots) {
          const s = c.querySelector(slot)
          slots[slot] = s && visible(s) ? round(s.getBoundingClientRect().top) : null
        }
        return { sel: sel(c), top: round(r.top), height: round(r.height), slots }
      })
      .sort((a, b) => a.top - b.top)
    const rows = []
    for (const m of measured) {
      const row = rows.find((x) => Math.abs(x.top - m.top) <= 2)
      if (row) row.cards.push(m)
      else rows.push({ top: m.top, cards: [m] })
    }
    rec.cardGrids.push({ card: grid.card, rows: rows.map((x) => ({ cards: x.cards })) })
  }

  // R11: bubbles with nothing in them, and a chat message that is only its author label
  const paints = (cs) =>
    ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs['padding' + s]) > 0) ||
    ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none') ||
    !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor)
  for (const el of document.querySelectorAll(cfg.bubbles.join(','))) {
    if (!visible(el) || srOnly(el)) continue
    rec.bubbles.push({ sel: sel(el), text: (el.textContent || '').trim(), hasMedia: el.querySelector('img,svg,pre,table,video,canvas') !== null, paints: paints(getComputedStyle(el)) })
  }
  for (const msg of document.querySelectorAll(cfg.messages.message)) {
    if (!visible(msg) || srOnly(msg)) continue
    const clone = msg.cloneNode(true)
    clone.querySelectorAll(cfg.messages.head).forEach((n) => n.remove())
    const head = msg.querySelector(cfg.messages.head)
    rec.messages.push({ sel: sel(msg), hasHead: head !== null, rest: (clone.textContent || '').trim(), hasMedia: msg.querySelector(cfg.messages.media) !== null })
  }

  // R18: the resting edge of every box a message is written in, with what is behind it and what fills it. A box that has the focus is left out: its edge is the accent then.
  // "Behind" is the nearest ancestor that paints opaquely (a see-through ancestor shows what is under it); null when none does.
  {
    const clear = /^(rgba\(0, 0, 0, 0\)|transparent)$/
    const seeThrough = (c) => clear.test(c) || (/^rgba\(/.test(c) && parseFloat(c.split(',')[3]) < 0.99)
    const behindOf = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const bg = getComputedStyle(p).backgroundColor
        if (!seeThrough(bg)) return bg
      }
      return null
    }
    for (const el of document.querySelectorAll((cfg.fieldBoxes || []).join(',') || 'x-none')) {
      if (!visible(el) || srOnly(el) || el.matches(':focus, :focus-within')) continue
      const cs = getComputedStyle(el)
      rec.fieldBoxes.push({
        sel: sel(el),
        edge: cs.borderTopColor,
        edgeWidth: parseFloat(cs.borderTopWidth) || 0,
        edgeStyle: cs.borderTopStyle,
        fill: seeThrough(cs.backgroundColor) ? null : cs.backgroundColor,
        behind: behindOf(el),
      })
    }
  }

  // R14: long text and the lines it really occupies (content height over line height)
  for (const lt of cfg.longText) {
    for (const el of document.querySelectorAll(lt.selector)) {
      if (!visible(el) || srOnly(el)) continue
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      const fontSize = parseFloat(cs.fontSize) || 14
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.2
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)
      rec.longText.push({
        sel: sel(el),
        lines: round(Math.max(0, r.height - pad) / lineHeight),
        maxLines: lt.maxLines,
        dataClamped: el.getAttribute('data-clamped'),
        // expanded by the reader: an ancestor that is open, or a toggle that says it controls this element and is open ("Show more" sits beside its text)
        expanded: el.closest('[aria-expanded="true"]') !== null || Array.from(document.querySelectorAll('[aria-expanded="true"][aria-controls]')).some((b) => b.getAttribute('aria-controls') === el.id),
      })
    }
  }

  // R12/R13: the visible text, node by node, outside raw/code/input text
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode()) && rec.textNodes.length < 6000) {
    const text = node.nodeValue
    if (!text || !text.trim()) continue
    const parent = node.parentElement
    if (!parent || parent.closest(cfg.rawExempt) || !hasBox(parent) || srOnly(parent)) continue
    const cs = getComputedStyle(parent)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    rec.textNodes.push({ sel: sel(parent), text: text.trim().slice(0, 2000) })
  }
  return rec
}

/** The expression CDP evaluates: the collector's own source, called with the config. */
export function collectExpression(cfg) {
  return `(${collect.toString()})(${JSON.stringify(cfg)})`
}
