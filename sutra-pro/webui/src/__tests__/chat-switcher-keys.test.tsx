/** The chat switcher's keyboard, which the old UI had and the migrated strip had lost.
 *
 *  Parity target: sutra_app/ui/static/js/chat_switch.js `nextIndex` + home.js `onSwitchKey`
 *  (home.js:1336-1344) — the strip is ONE tab stop (roving tabindex), ArrowLeft/ArrowRight wrap
 *  along it, Home/End jump to its ends, and the keys move focus only: the chat is chosen with
 *  Enter or Space, the button's own click.
 *
 *  What a break looks like: drop the `onKeyDown` from ChatSwitcher and every arrow/Home/End test
 *  here fails (focus never moves); drop the roving `tabIndex` and the tab-stop test fails (every
 *  tab is back in the Tab order, so a keyboard reader walks the whole strip).
 *
 *  The strip reads GET /api/chats (sutra_app/orchestrator/api/chat.py) and GET /api/needs-you;
 *  both are stubbed, no server is reached and nothing here spends model quota.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

vi.mock('../api/events', () => ({ subscribeEvents: () => vi.fn() }))

import { ChatSwitcher, nextIndex } from '../components/chat/ChatSwitcher'
import type { ChatSessionOut } from '../api/chat'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sess = (id: string, over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({
  id,
  node_id: `nd_${id}`,
  kind: 'department',
  title: id,
  writable: true,
  status: 'active',
  last_message_id: 0,
  ...over,
})

/** Company, Atlas, Web — the order the strip sorts them into (org first, then by title). */
const SESSIONS: ChatSessionOut[] = [
  sess('cs_org', { kind: 'org', title: 'Sutra', node_id: 'org' }),
  sess('cs_web', { title: 'Web' }),
  sess('cs_atlas', { title: 'Atlas' }),
]

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/chats') return Promise.resolve(json(200, SESSIONS))
    if (url === '/api/needs-you') return Promise.resolve(json(200, []))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${url}` } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

/** The three tabs, in the order the strip draws them. */
async function strip(activeSid = 'cs_atlas', onOpen = vi.fn()): Promise<{ tabs: HTMLElement[]; onOpen: ReturnType<typeof vi.fn> }> {
  render(<ChatSwitcher activeSid={activeSid} onOpen={onOpen} />)
  await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(3))
  const tabs = screen.getAllByRole('tab')
  expect(tabs.map((t) => t.textContent)).toEqual(['Company', 'Atlas', 'Web'])
  return { tabs, onOpen }
}

/** Press a key on the tab that has focus, the way a reader does. */
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement as Element, { key })
}

describe('ChatSwitcher keyboard (chat_switch.js nextIndex parity)', () => {
  it('ArrowRight and ArrowLeft walk the strip, and wrap at both ends', async () => {
    const { tabs } = await strip()
    tabs[0].focus()
    expect(document.activeElement).toBe(tabs[0])

    press('ArrowRight')
    expect(document.activeElement).toBe(tabs[1])
    press('ArrowRight')
    expect(document.activeElement).toBe(tabs[2])
    // past the last tab: back to the first
    press('ArrowRight')
    expect(document.activeElement).toBe(tabs[0])
    // and back the other way, wrapping to the last
    press('ArrowLeft')
    expect(document.activeElement).toBe(tabs[2])
    press('ArrowLeft')
    expect(document.activeElement).toBe(tabs[1])
  })

  it('Home goes to the first tab and End to the last', async () => {
    const { tabs } = await strip()
    tabs[1].focus()

    press('End')
    expect(document.activeElement).toBe(tabs[2])
    press('Home')
    expect(document.activeElement).toBe(tabs[0])
  })

  it('moving along the strip opens nothing: the chat is chosen with Enter or Space', async () => {
    const { tabs, onOpen } = await strip()
    tabs[0].focus()
    press('ArrowRight')
    press('End')
    press('Home')
    expect(onOpen).not.toHaveBeenCalled()

    // Enter on a focused button is a click: that, and only that, opens the chat.
    fireEvent.click(document.activeElement as Element)
    expect(onOpen).toHaveBeenCalledWith('cs_org')
  })

  it('ignores a key it does not own, and leaves focus where it was', async () => {
    const { tabs } = await strip()
    tabs[1].focus()
    press('ArrowDown')
    press('a')
    press('PageUp')
    expect(document.activeElement).toBe(tabs[1])
  })

  it('is one tab stop: only the chat being read is in the Tab order', async () => {
    const { tabs } = await strip('cs_web')
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '-1', '0'])
    expect(screen.getByRole('tab', { name: /Web/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('keeps a tab stop when the open chat is not one of the tabs (a node drawer chat)', async () => {
    const { tabs } = await strip('cs_somewhere_else')
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    expect(tabs.every((t) => t.getAttribute('aria-selected') === 'false')).toBe(true)
  })

  it('nextIndex is chat_switch.js nextIndex, to the number', () => {
    expect(nextIndex('ArrowRight', 3, 0)).toBe(1)
    expect(nextIndex('ArrowRight', 3, 2)).toBe(0)
    expect(nextIndex('ArrowLeft', 3, 0)).toBe(2)
    expect(nextIndex('ArrowLeft', 3, 2)).toBe(1)
    expect(nextIndex('Home', 3, 2)).toBe(0)
    expect(nextIndex('End', 3, 0)).toBe(2)
    expect(nextIndex('Enter', 3, 0)).toBe(-1)
    expect(nextIndex(' ', 3, 0)).toBe(-1)
    expect(nextIndex('ArrowRight', 0, 0)).toBe(-1)
    expect(nextIndex('ArrowRight', 3, 1.5)).toBe(-1)
  })
})
