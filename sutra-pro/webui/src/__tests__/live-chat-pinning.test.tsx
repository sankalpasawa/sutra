/** Reading older messages is never interrupted: the chat follows its newest line until the reader moves up, then it stays where it is and a button
 *  says how many arrived below. The server is stubbed; a `chat.message` frame is what it sends when a message is stored. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

type Feed = (e: { type: string; data: unknown }) => void
const feeds = new Set<Feed>()
vi.mock('../api/events', () => ({
  subscribeEvents: (fn: Feed) => {
    feeds.add(fn)
    return () => void feeds.delete(fn)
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
  const box = container.querySelector('.ch-scroll') as HTMLElement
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
    feeds.forEach((say) => say({ type: 'chat.message', data: { session_id: SID } }))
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

  it('stays at the end when a card that came grows, and where it is once the reader moved up or pressed something in it', async () => {
    const grown: Array<() => void> = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(private seen: () => void) {}
      observe = (): void => void grown.push(this.seen)
      disconnect = (): void => void grown.splice(grown.indexOf(this.seen), 1)
    })
    const grows = (to: number): void => {
      contentH = to
      grown.forEach((seen) => seen())
    }
    const box = await mountChat()
    await arrives(4, 'fourth', 1300)
    grows(1455) // its question and its choices are read
    expect(box.scrollTop).toBe(1455)
    fireEvent.pointerDown(screen.getByText('fourth'))
    grows(1900) // what the reader opened grows under their hand
    expect(box.scrollTop).toBe(1455)
    await arrives(5, 'fifth', 2000)
    grows(2100)
    expect(box.scrollTop).toBe(2100)
    readerScrollsTo(box, 2100 - VIEW_H)
    readerScrollsTo(box, 300)
    grows(2400)
    expect(box.scrollTop).toBe(300)
  })

  it('goes no further than the head of a question that came after your last words, until you moved in the chat', async () => {
    const box = await mountChat()
    let head = 1300 // where the question begins
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { top: this.dataset.mid === 'm-5' ? head - box.scrollTop : 0 } as DOMRect
    })
    history = [...history, { ...stored(4, 'A website for the hotel'), role: 'user' }, { ...stored(5, ''), kind: 'card', card: { type: 'choice', question: 'Which team fits best?', options: [{ id: 'web', label: 'Web' }] } }]
    await arrives(6, 'I gave this to three teams', 2400)
    expect(box.scrollTop).toBe(1300 - 12)
    fireEvent.scroll(box) // what a browser says after every move, its own too
    await arrives(7, 'Words has this to do', 2600)
    expect(box.scrollTop).toBe(1300 - 12)
    // a card above grows, and the browser moves the chat along by itself: that was not the reader
    head += 376
    contentH += 376
    readerScrollsTo(box, box.scrollTop + 376)
    await arrives(8, 'Photos has this to do', 3100)
    expect(box.scrollTop).toBe(head - 12)
    readerScrollsTo(box, 3100 - VIEW_H)
    await arrives(9, 'Pages has this to do', 3400)
    expect(box.scrollTop).toBe(3400)
    vi.restoreAllMocks()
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
