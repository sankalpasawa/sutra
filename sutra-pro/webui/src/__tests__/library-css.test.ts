import library from '../styles/library.css?raw'
import libraryPro from '../styles/library-pro.css?raw'
import templatesTab from '../screens/library/TemplatesTab.tsx?raw'
import skillsTab from '../screens/library/SkillsTab.tsx?raw'

/** The alignment contract of the Library cards (class names are stable; audit rule R10). jsdom has no layout, so the rules that
 *  make the heights equal and the badges one column are asserted in the stylesheet itself. */

/** The declarations of the rule whose selector is exactly `selector` (the first match), collapsed to one line. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1].replace(/\s+/g, ' ').trim()
}

describe('Library card alignment contract', () => {
  it('a grid row stretches its cards, and a card is a four-row grid with the foot last', () => {
    expect(rule(library, '.grid')).toContain('align-items: stretch')
    const card = rule(library, '.lib-card')
    expect(card).toContain('display: grid')
    expect(card).toContain('grid-template-rows: auto auto 1fr auto')
  })

  it('the foot row is pinned to the bottom of the card', () => {
    expect(rule(library, '.foot-row')).toContain('margin-top: auto')
  })

  it('a name holds two lines whatever it says; the meta clamps in the markup', () => {
    expect(rule(library, '.cname')).toContain('min-height: calc(2 * 1.3em)')
    expect(rule(library, '.cname')).toContain('line-height: 1.3')
    expect(templatesTab).toMatch(/className="cname clamp-2"/)
    expect(templatesTab).toMatch(/className="cmeta clamp-3"/)
    expect(skillsTab).toMatch(/className="cname clamp-2"/)
  })

  it('ALWAYS, ASK and NEVER occupy one fixed column, on one baseline with the rule text', () => {
    const row = rule(library, '.rule')
    expect(row).toContain('display: grid')
    expect(row).toContain('grid-template-columns: 5.25rem minmax(0, 1fr)')
    expect(row).toContain('align-items: baseline')
    const tag = rule(library, '.rule-tag')
    expect(tag).toContain('width: 100%')
    expect(tag).toContain('max-width: 5.25rem')
    expect(tag).toContain('text-align: center')
    expect(tag).toContain('justify-self: start')
  })

  it('the Rules list gives its words one column too', () => {
    expect(rule(libraryPro, '.rl-row')).toContain('grid-template-columns: 6.5rem minmax(0, 1fr) auto')
    expect(rule(libraryPro, '.rl-row .rule-tag')).toContain('max-width: 6.5rem')
  })

  it('keeps no style of the removed combined tab (the three explainer tiles, the action badge)', () => {
    expect(library).not.toMatch(/\.how\b|\.how-step|\.act\b|\.lib-divider|\.lib-noresults/)
  })
})
