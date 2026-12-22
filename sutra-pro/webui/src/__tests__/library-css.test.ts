import library from '../styles/library.css?raw'
import libraryPro from '../styles/library-pro.css?raw'
import layout from '../styles/layout.css?raw'
import templatesTab from '../screens/library/TemplatesTab.tsx?raw'
import skillsTab from '../screens/library/SkillsTab.tsx?raw'

/** Every stylesheet and every Library source file, by path under src/ (a gate that scans nothing proves nothing). */
const stylesheets = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const libraryScreens = import.meta.glob('../screens/library/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** The alignment contract of the Library cards (class names are stable; audit rule R10). jsdom has no layout, so the rules that
 *  make the heights equal and the badges one column are asserted in the stylesheet itself. */

/** The declarations of the rule whose selector is exactly `selector` (the first match), collapsed to one line. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1].replace(/\s+/g, ' ').trim()
}

describe('Library cards are the shared .card primitive', () => {
  it('both tabs draw `card` (a flex column that may shrink) and name no `lib-card` anywhere in screens/library', () => {
    expect(Object.keys(libraryScreens).length).toBeGreaterThan(5)
    expect(templatesTab).toMatch(/<Link className="card"[\s>]/) // D805: a template's card is one link to its page
    expect(skillsTab).toMatch(/<article className="card"[\s>]/)
    expect(Object.entries(libraryScreens).filter(([, code]) => code.includes('lib-card')).map(([file]) => file)).toEqual([])
    const primitive = rule(layout, '.card')
    expect(primitive).toContain('display: flex')
    expect(primitive).toContain('flex-direction: column')
    expect(primitive).toContain('min-width: 0')
  })

  it('no stylesheet defines `.lib-card`: the card contract has one home, layout.css', () => {
    expect(Object.keys(stylesheets).length).toBeGreaterThan(40)
    expect(Object.entries(stylesheets).filter(([, css]) => /\.lib-card\b/.test(css)).map(([file]) => file)).toEqual([])
  })

  it('the Library adds only its look to a card of its grid: no second display or row template', () => {
    const look = rule(library, '.grid > .card')
    expect(look).toContain('border-radius: var(--radius-lg)')
    expect(look).toContain('padding: 16px 17px')
    expect(look).toContain('gap: 10px')
    expect(look).not.toMatch(/display|grid-template|align-content|min-width/)
    expect(rule(library, '.grid > .card:hover')).toContain('box-shadow: var(--shadow)')
  })
})

describe('Library card alignment contract', () => {
  it('a grid row stretches its cards', () => {
    expect(rule(library, '.grid')).toContain('align-items: stretch')
  })

  it('the foot row is the primitive\'s `.card-foot`: pinned to the bottom of the card by layout.css, not by a rule of its own', () => {
    expect(rule(layout, '.card > .card-foot')).toContain('margin-top: auto')
    expect(library).not.toMatch(/\.foot-row\s*\{[^}]*margin-top/)
    expect(templatesTab).toMatch(/<div className="foot-row card-foot">/)
    expect(skillsTab).toMatch(/<div className="foot-row card-foot">/)
  })

  it('the template cards of one grid row share their rows, so a footer that wraps starts level with its neighbours\'', () => {
    const card = rule(library, '.grid-tpl > .card')
    expect(card).toContain('grid-row: span 4') // crow, cname, cmeta, card-foot
    expect(card).toContain('grid-template-rows: subgrid')
    expect(rule(library, '.grid-tpl > .card > .card-foot')).toContain('margin-top: 0')
    expect(rule(library, '.grid-tpl .foot-row')).toContain('flex-wrap: wrap')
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
