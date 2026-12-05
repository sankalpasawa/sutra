/** Scroll pinning in the component that actually does it: <LiveChat> (components/chat/LiveChat.tsx,
 *  the pinning layout effect at :222-233, `onScroll` at :256-267, `jumpLatest` at :269-275 and the
 *  pill button at :333-337). The pure helpers it is built from are asserted in chat-scroll.test.ts;
 *  removing LiveChat's own pinning left that suite green, which is the hole these tests close.
 *
 *  What each test proves when it is broken:
 *    - "follows the newest line": delete `el.scrollTop = el.scrollHeight` from the layout effect and
 *      the transcript never moves with a new message.
 *    - "parks when the reader moves up": delete `setParked(true)` from `onScroll` and the reader is
 *      yanked back to the bottom mid-sentence.
 *    - "says how many arrived below": drop the pill button and nothing tells the parked reader that
 *      messages came in.
 *    - "jump to latest": empty `jumpLatest` and the pill becomes a dead control.
 *
 *  The server is stubbed: GET /api/chats/{sid} and GET /api/chats/{sid}/messages
 *  (sutra_app/orchestrator/api/chat.py; api/chat.ts:107-114), and the SSE feed is a handler the test
 *  fires `chat.message` into — exactly what the server sends when a message is stored. No request
 *  that starts or advances a turn is made, so no model quota is spent.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

let feed: ((e: { type: string; data: unknown }) => void) | null = null
vi.mock('../api/events', () => ({
  subscribeEvents: (fn: (e: { type: string; data: unknown }) => void) => {
    feed = fn
    return vi.fn()
  },
}))

import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull, ChatSessionOut } from '../api/chat'

const SID = 'cs_x'
const VIEW_H = 400
/** The slop LiveChat reads "at the bottom" with (scroll.ts SLOP). */
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const session: ChatSessionOut = {
  id: SID,
  node_id: 'dpt_x',
  kind: 'department',
  title: 'Pulse',
  writable: true,
  status: 'active',
  last_message_id: 0,
}

const stored = (id: number, text: string): ChatMessageFull => ({
  id,
  session_id: SID,
  role: 'agent',
  who: 'Identity',
  kind: 'text',
  text,
  at: `t${id}`,
})

let history: ChatMessageFull[]
/** What the box would report as its content height; the test grows it with the transcript. */
let contentH: number
let urls: string[]

beforeEach(() => {
  feed = null
  urls = []
  contentH = 1000
  history = [stored(1, 'first'), stored(2, 'second'), stored(3, 'third')]
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    urls.push(`${method} ${url}`)
    if (method === 'GET' && url.includes('/messages')) return Promise.resolve(json(200, { messages: history, next_after: history.at(-1)?.id ?? 0 }))
    if (method === 'GET' && /\/api\/chats\/[^/?]+$/.test(url)) return Promise.resolve(json(200, session))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${method} ${url}` } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

/** Mount the chat and hand back its scroll box, with the geometry a browser would report
 *  (jsdom lays nothing out, so scrollHeight/clientHeight are defined here; scrollTop is real). */
async function mountChat(): Promise<HTMLElement> {
  const { container } = render(<LiveChat sid={SID} who="Identity" />)
  const box = container.querySelector('.lc-scroll') as HTMLElement
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => VIEW_H })
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => contentH })
  await screen.findByText('third')
  return box
}

/** A message is stored: the server's `chat.message` frame makes the chat re-read its history. */
async function arrives(id: number, text: string, grownTo: number): Promise<void> {
  history = [...history, stored(id, text)]
  contentH = grownTo
  await act(async () => {
    feed?.({ type: 'chat.message', data: { session_id: SID } })
  })
  await screen.findByText(text)
}

/** The reader drags the transcript to `top` — a browser fires one scroll event per move. */
function readerScrollsTo(box: HTMLElement, top: number): void {
  box.scrollTop = top
  fireEvent.scroll(box)
}

const pill = (): HTMLElement | null => screen.queryByRole('button', { name: /new message/ })

describe('<LiveChat> scroll pinning', () => {
  it('follows the newest line while the reader is at the bottom, and shows no pill', async () => {
    const box = await mountChat()
    // the history that just arrived is pinned to the bottom of the box
    await waitFor(() => expect(box.scrollTop).toBe(1000))
    expect(pill()).toBeNull()

    await arrives(4, 'fourth', 1300)
    await waitFor(() => expect(box.scrollTop).toBe(1300))
    expect(pill()).toBeNull()
  })

  it('parks where the reader is when they move up, and says how many arrived below', async () => {
    const box = await mountChat()
    await waitFor(() => expect(box.scrollTop).toBe(1000))

    // at the bottom, then dragged up into the older messages
    readerScrollsTo(box, 1000 - VIEW_H) // 600: the bottom of the content
    readerScrollsTo(box, 300)

    await arrives(4, 'fourth', 1300)
    expect(box.scrollTop).toBe(300) // not yanked: reading is never interrupted
    expect(pill()).toHaveTextContent('1 new message below')

    await arrives(5, 'fifth', 1600)
    expect(box.scrollTop).toBe(300)
    expect(pill()).toHaveTextContent('2 new messages below')
  })

  it('the pill jumps to the latest line, and goes away once it is read', async () => {
    const box = await mountChat()
    await waitFor(() => expect(box.scrollTop).toBe(1000))
    readerScrollsTo(box, 600)
    readerScrollsTo(box, 300)
    await arrives(4, 'fourth', 1300)

    const jump = pill() as HTMLElement
    expect(jump).not.toBeNull()
    fireEvent.click(jump)

    expect(box.scrollTop).toBe(1300) // the bottom of the grown content
    await waitFor(() => expect(pill()).toBeNull())

    // and it is following again: the next message moves the transcript on its own
    await arrives(5, 'fifth', 1600)
    await waitFor(() => expect(box.scrollTop).toBe(1600))
    expect(pill()).toBeNull()
  })

  it('scrolling back down to the bottom un-parks it without the pill being pressed', async () => {
    const box = await mountChat()
    await waitFor(() => expect(box.scrollTop).toBe(1000))
    readerScrollsTo(box, 600)
    readerScrollsTo(box, 300)
    await arrives(4, 'fourth', 1300)
    expect(pill()).toHaveTextContent('1 new message below')

    readerScrollsTo(box, 1300 - VIEW_H) // the reader scrolls back to the newest line
    await waitFor(() => expect(pill()).toBeNull())

    await arrives(5, 'fifth', 1600)
    await waitFor(() => expect(box.scrollTop).toBe(1600))
  })
})
