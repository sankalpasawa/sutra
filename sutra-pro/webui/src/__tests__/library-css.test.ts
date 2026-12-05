import css from '../styles/library.css?raw'

/** jsdom does no layout, so this proves the DECLARATIONS that make the Library's cards align (the pixels are checked by the layout audit,
 *  rule R10 card-rows). The class names .lib-card .cname .cmeta .foot-row .rule .rule-tag are a stable contract of that audit. */

const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The declarations of every rule whose selector list is exactly `selector`, joined. */
function rule(selector: string): string {
  const out: string[] = []
  for (const m of squash(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) out.push(m[2].trim())
  }
  if (out.length === 0) throw new Error(`no rule "${selector}"`)
  return out.join(' ')
}

describe('library.css: equal-height cards', () => {
  it('the grid stretches its cards and each card is four rows, the third taking the spare height', () => {
    expect(rule('.grid')).toContain('align-items: stretch')
    const card = rule('.lib-card')
    expect(card).toContain('display: grid')
    expect(card).toContain('grid-template-rows: auto auto 1fr auto')
  })

  it('the foot is pinned to the bottom of the card', () => {
    expect(rule('.foot-row')).toContain('margin-top: auto')
    expect(rule('.foot-row')).not.toMatch(/margin-top: (?!auto)/)
  })

  it('the name reserves two lines, so a one-line name does not move the rows under it', () => {
    expect(rule('.cname')).toContain('min-height: calc(2 * 1.3em)')
    expect(rule('.cname')).toContain('line-height: 1.3')
  })
})

describe('library.css: the ALWAYS / ASK / NEVER column', () => {
  it('a rule is two columns, the tag column fixed', () => {
    const r = rule('.rule')
    expect(r).toContain('display: grid')
    expect(r).toContain('grid-template-columns: 5.25rem minmax(0, 1fr)')
    expect(r).toContain('align-items: baseline')
  })

  it('every tag has the same width and starts at the same left', () => {
    const t = rule('.rule-tag')
    expect(t).toContain('width: 100%')
    expect(t).toContain('max-width: 5.25rem')
    expect(t).toContain('justify-self: start')
    expect(t).toContain('text-align: center')
    expect(t).not.toContain('flex: none')
  })

  it('the rule text can shrink, so a long word never pushes the card wider', () => {
    expect(rule('.rule-text')).toContain('min-width: 0')
  })
})
