/** CSS contract of an overflow that was measured in headless Chrome: a long file name in the chat stuck out of the bubble; its name is cut. jsdom does no
 *  layout, so the cause is pinned in the stylesheets. */
import kit from '../styles/kit.css?raw'
import chat from '../styles/chat.css?raw'

/** The declarations of the rule whose selector is exactly `selector` and that is NOT inside an @media block (the first top-level one), or ''. */
function rule(css: string, selector: string): string {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
  return re.exec(flat)?.[1] ?? ''
}
const has = (body: string, decl: string): boolean =>
  body.split(';').some((d) => d.trim().replace(/\s+/g, ' ') === decl)

describe('a file in the chat stays inside its line', () => {
  it('the file is a row that may shrink, up to a width of its own', () => {
    const body = rule(chat, '.ch-files li')
    expect(has(body, 'max-width: 240px')).toBe(true)
    expect(has(body, 'min-width: 0')).toBe(true)
    expect(has(rule(chat, '.ch-files'), 'max-width: 100%')).toBe(true)
  })

  it('the name is one line cut with an ellipsis, and the icon keeps its size', () => {
    const name = rule(kit, '.k-ell')
    expect(has(name, 'overflow: hidden')).toBe(true)
    expect(has(name, 'text-overflow: ellipsis')).toBe(true)
    expect(has(name, 'white-space: nowrap')).toBe(true)
    expect(has(rule(chat, '.ch-files .icon'), 'flex: none')).toBe(true)
  })

  it('a link that fills a cell of a table is cut there and does not run under the next cell', () => {
    expect(has(rule(kit, '.k-tr > * > a.k-ell'), 'display: block')).toBe(true)
  })

  it('the rule reader finds nothing for a selector that is not there', () => {
    expect(rule(chat, '.ch-no-such-rule')).toBe('')
  })
})
