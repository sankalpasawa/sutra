/** The Agent Org layout contract, read from the stylesheets (jsdom cannot lay anything out; the real proof is measuring the page in a
 *  browser: audit R9). These pin the rules whose absence caused the owner's screenshots: a stage 0px high, a team strip that grew
 *  downward, "sutra-pulse" crushed to "sutra-/pulse", controls of different heights. */
import { describe, expect, it } from 'vitest'

const sheets = import.meta.glob('../styles/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const css = (name: string): string => {
  const sheet = sheets[`../styles/${name}`]
  if (!sheet) throw new Error(`no stylesheet ${name}`)
  return sheet.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** The declarations of every rule whose selector list holds exactly `selector`, outside any @media block (later ones win). */
function decls(sheet: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  const flat = sheet.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(',').some((s) => s.trim() === selector)) continue
    for (const d of m[2].split(';')) {
      const at = d.indexOf(':')
      if (at > 0) out[d.slice(0, at).trim()] = d.slice(at + 1).trim()
    }
  }
  return out
}

describe('the stage', () => {
  it('.org-stage is a grid whose one row and one column are minmax(0, 1fr), at least 320px tall', () => {
    const stage = decls(css('graph.css'), '.org-stage')
    expect(stage.display).toBe('grid')
    expect(stage['grid-template-rows']).toBe('minmax(0, 1fr)')
    expect(stage['grid-template-columns']).toBe('minmax(0, 1fr)')
    expect(stage['min-height']).toBe('320px')
  })

  it('.org-stage-main may shrink (min-height 0, min-width 0) and has no height of its own', () => {
    const main = decls(css('workflow-graph.css'), '.org-stage-main')
    expect(main['min-height']).toBe('0')
    expect(main['min-width']).toBe('0')
    expect(main).not.toHaveProperty('height')
    expect(main.position).toBe('relative')
  })

  it('the split only adds the side column; it does not turn the stage back into a block', () => {
    const split = decls(css('workflow-graph.css'), '.org-stage.org-stage-split')
    expect(split['grid-template-columns']).toBe('minmax(0, 1fr) minmax(260px, 340px)')
    expect(split).not.toHaveProperty('display')
  })

  it('the pane fills the main cell', () => {
    const pane = decls(css('workflow-graph.css'), '.wgpane')
    expect(pane.position).toBe('absolute')
    expect(pane.inset).toBe('0')
  })
})

describe('the team strip', () => {
  it('is ONE horizontal row that scrolls sideways and never shrinks', () => {
    const strip = decls(css('workflow-graph.css'), '.orgcards')
    expect(strip.display).toBe('grid')
    expect(strip['grid-auto-flow']).toBe('column')
    expect(strip['grid-auto-columns']).toBe('minmax(260px, 320px)')
    expect(strip['overflow-x']).toBe('auto')
    expect(strip.flex).toBe('none')
  })

  it("a card's name stays on one line: the state drops beneath a long name, and the name is nowrap, may shrink and ends in an ellipsis (R4: 'software-engineering' was two lines)", () => {
    const head = decls(css('workflow-graph.css'), '.orgcardhead')
    expect(head.display).toBe('flex')
    expect(head['flex-wrap']).toBe('wrap')
    const name = decls(css('workflow-graph.css'), '.orgname')
    expect(name['white-space']).toBe('nowrap')
    expect(name['min-width']).toBe('0')
    expect(name['max-width']).toBe('100%')
    expect(name.overflow).toBe('hidden')
    expect(name['text-overflow']).toBe('ellipsis')
  })
})

describe('the List row', () => {
  it('the name never wraps and never shows through its neighbour (nowrap + ellipsis, min-width 0)', () => {
    const name = decls(css('workflow-graph.css'), '.wgolab')
    expect(name['white-space']).toBe('nowrap')
    expect(name['min-width']).toBe('0')
    expect(name['text-overflow']).toBe('ellipsis')
  })

  it('the description is the column that gives way (min-width 0, ellipsis)', () => {
    const sub = decls(css('workflow-graph.css'), '.wgosub')
    expect(sub['min-width']).toBe('0')
    expect(sub['text-overflow']).toBe('ellipsis')
    expect(sub['white-space']).toBe('nowrap')
  })

  it('a row is a grid with a name column of its own and the description as the flexible one', () => {
    const row = decls(css('workflow-graph.css'), '.wgobtn')
    expect(row.display).toBe('grid')
    expect(row['align-items']).toBe('center')
    expect(row['grid-template-columns']).toBe('14px minmax(0, max-content) minmax(0, 1fr) auto 7px')
  })
})

describe('the controls bar', () => {
  it('the segmented buttons share one height', () => {
    const seg = decls(css('graph-live.css'), '.org-controls .seg button')
    expect(seg.height).toBe('var(--control-h-sm)')
    expect(seg['white-space']).toBe('nowrap')
  })
})

describe('the reader of the stylesheet', () => {
  it('finds a rule and a declaration (a reader that finds nothing would pass every test above for the wrong reason)', () => {
    expect(decls('.a, .b { color: red; margin: 0 }', '.b')).toEqual({ color: 'red', margin: '0' })
    expect(decls('.a { color: red }', '.b')).toEqual({})
  })
})
