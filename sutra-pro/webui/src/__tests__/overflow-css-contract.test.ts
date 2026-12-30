/** CSS contract of two overflows measured in headless Chrome (FIX-WEB-SHELL 2). jsdom does no layout, so the cause is pinned in the stylesheets:
 *
 *  - Attention > Finished lately: `<li class=atc-fin>` holds the row (`.atc-finrow`) AND the Start-from-this form (`.atc-startfrom`).
 *    As a flex ROW the form landed beside the row and a long title pushed the buttons out of the card; as a COLUMN the form is under
 *    the row at the card's width, and the row (and its name) may shrink.
 *  - a file in the chat: a long file name stuck out of the bubble; its name is cut. */
import attention from '../styles/attention-cards.css?raw'
import startHome from '../styles/start-home.css?raw'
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

describe('Finished lately: the form opens inside its card and the row cannot push out of it', () => {
  it('.atc-fin is a column (the form under the row, full width) that may shrink', () => {
    const body = rule(attention, '.atc-fin')
    expect(has(body, 'display: flex')).toBe(true)
    expect(has(body, 'flex-direction: column')).toBe(true)
    expect(has(body, 'align-items: stretch')).toBe(true)
    expect(has(body, 'min-width: 0')).toBe(true)
  })

  it('the row and the form are flex/grid items that may shrink (min-width: 0)', () => {
    expect(has(rule(startHome, '.atc-finrow'), 'min-width: 0')).toBe(true)
    expect(has(rule(startHome, '.atc-startfrom'), 'min-width: 0')).toBe(true)
  })

  it('a long run name is one line cut with an ellipsis, not a reason to widen the row', () => {
    const body = rule(attention, '.atc-fname')
    expect(has(body, 'overflow: hidden')).toBe(true)
    expect(has(body, 'text-overflow: ellipsis')).toBe(true)
    expect(has(body, 'white-space: nowrap')).toBe(true)
  })

  it('on a narrow screen the row wraps its buttons (the row, not the card, wraps)', () => {
    const narrow = attention.slice(attention.indexOf('@media (max-width: 760px)'))
    expect(narrow).toMatch(/\.atc-finrow\s*\{\s*flex-wrap:\s*wrap;?\s*\}/)
    expect(narrow).not.toMatch(/\.atc-fin\s*\{\s*flex-wrap/)
  })
})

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

  it('the rule reader finds nothing for a selector that is not there', () => {
    expect(rule(chat, '.ch-no-such-rule')).toBe('')
  })
})
