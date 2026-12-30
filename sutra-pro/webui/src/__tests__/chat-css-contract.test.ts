/** CSS contract of the chat column. jsdom does no layout, so the cause of a page that scrolls sideways is pinned in the
 *  stylesheet itself: a flex item that holds text may shrink only if it says `min-width: 0`; otherwise its content width wins. */
import chat from '../styles/chat.css?raw'
import cards from '../styles/chat-cards.css?raw'

/** The declarations of the rule whose selector list is exactly `selector` (the last such rule), or ''. */
function rule(css: string, selector: string): string {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g')
  let last = ''
  for (const m of flat.matchAll(re)) last = m[1]
  return last
}
const has = (body: string, decl: string): boolean => new RegExp(`(^|;|\\s)${decl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(;|$)`).test(body.trim())

describe('the chat column cannot be widened by its content', () => {
  it.each(['.chat', '.ch-who', '.ch-said', '.ch-files li', '.ch-write textarea'])('%s may shrink below its content', (part) => {
    expect(has(rule(chat, part), 'min-width: 0')).toBe(true)
  })

  it.each(['.ch-bubble', '.ch-said', '.ch-note', '.ch-hit'])('%s breaks a word that is longer than the column', (part) => {
    expect(has(rule(chat, part), 'overflow-wrap: anywhere')).toBe(true)
  })

  it('the message box is as high as its words from the start, also the grey ones; your own words are 320 px wide in the column of 360', () => {
    expect(has(rule(chat, '.ch-write textarea'), 'field-sizing: content')).toBe(true)
    expect(has(rule(chat, '.ch-bubble'), 'max-width: min(100% - 8px, 520px)')).toBe(true)
  })

  it('a card holds long words inside the column (min-width: 0, wrapping text)', () => {
    expect(has(rule(cards, '.cc'), 'min-width: 0')).toBe(true)
    expect(has(rule(cards, '.cc-title'), 'overflow-wrap: anywhere')).toBe(true)
  })

  it('the rule reader itself finds nothing for a selector that is not there', () => {
    expect(rule(chat, '.no-such-rule')).toBe('')
  })
})
