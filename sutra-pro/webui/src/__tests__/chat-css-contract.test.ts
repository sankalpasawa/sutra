/** CSS contract of the chat column. jsdom does no layout, so the cause of the 16,003px sideways scroll of /chat/:sid is pinned in
 *  the stylesheet itself: a flex item that holds text (and the tab strip `.lc-switch`, `overflow-x:auto`, inside it) may shrink only
 *  if it says `min-width: 0`; otherwise its content width wins and the page scrolls. */
import livechat from '../styles/livechat.css?raw'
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
  it('.lc may shrink below its content (min-width: 0)', () => {
    expect(has(rule(livechat, '.lc'), 'min-width: 0')).toBe(true)
  })

  it('.lc-page is the full width and may shrink (min-width: 0; width: 100%)', () => {
    const body = rule(livechat, '.lc-page')
    expect(has(body, 'min-width: 0')).toBe(true)
    expect(has(body, 'width: 100%')).toBe(true)
  })

  it('every child of the transcript may shrink (.lc-scroll > * { min-width: 0 })', () => {
    expect(has(rule(livechat, '.lc-scroll > *'), 'min-width: 0')).toBe(true)
  })

  it('a card holds long words inside the column (min-width: 0, wrapping text)', () => {
    expect(has(rule(cards, '.cc'), 'min-width: 0')).toBe(true)
    expect(has(rule(cards, '.cc-title'), 'overflow-wrap: anywhere')).toBe(true)
  })

  it('the rule reader itself finds nothing for a selector that is not there', () => {
    expect(rule(livechat, '.lc-no-such-rule')).toBe('')
  })
})
