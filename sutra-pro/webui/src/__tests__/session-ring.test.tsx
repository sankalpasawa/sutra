import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { AgentSession } from '../components/session/AgentSession'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { assistantText, event, page, userPrompt } from '../test/sessionKit'
import type { TranscriptEvent } from '../api/sessionFeed'

// D537: a live tail is a bounded ring of the newest 500 events, drawn by the conversation view and the raw view alike, followed while the
// reader is at the bottom, and a "Jump to latest" button when they scrolled up. The ring's arithmetic is proven in use-session-feed.test.tsx;
// this file proves what the reader sees from a live feed of 1,200 events served page by page.

const SID = 'cs_ring'
const url = (query: string): string => `GET /api/chats/${SID}/transcript?${query}`
/** Event i of the session: the owner's prompt first, then one reply a line (each its own message). */
const at = (i: number): TranscriptEvent => (i === 0 ? userPrompt(0, 'Start the long job') : assistantText(i, `reply ${i}`))
const range = (from: number, to: number): TranscriptEvent[] => Array.from({ length: to - from }, (_, k) => at(from + k))
/** Bytes: every event is 100 long, so the page of events [from, from + 100) ends at `(from + 100) * 100`. */
const endOf = (n: number): number => n * 100

/** A session that is live and has `total` events: the tail page, then one `after=` page each, then the empty one. */
function liveSession(total: number, live = true): Record<string, ReturnType<typeof page>> {
  const table: Record<string, ReturnType<typeof page>> = {
    [url('limit=100')]: page({ session_id: SID, live, events: range(0, 100), next_after: endOf(100), prev_before: null }),
  }
  for (let from = 100; from < total; from += 100) {
    table[url(`after=${endOf(from)}&limit=100`)] = page({ session_id: SID, live, events: range(from, from + 100), next_after: endOf(from + 100) })
  }
  table[url(`after=${endOf(total)}&limit=100`)] = page({ session_id: SID, live, events: [], next_after: endOf(total) })
  return table
}

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers()
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const settle = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
async function mountLive(total: number): Promise<ReturnType<typeof render>> {
  h = routeFetch(liveSession(total))
  const view = render(<AgentSession sessionId={SID} />)
  await settle(0)
  await settle(3000)
  return view
}

/** Give the scroll box real measures (jsdom has none): 2000 tall, 400 shown, the reader at `top`. */
function measure(el: HTMLElement, top: number): { top: () => number } {
  let scrollTop = top
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 2000 })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 400 })
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => scrollTop, set: (v: number) => (scrollTop = v) })
  return { top: () => scrollTop }
}

describe('a live feed of 1,200 events', () => {
  it('the conversation shows the newest 500 and says so with the count', async () => {
    const { container } = await mountLive(1200)
    const note = container.querySelector('.as-ring') as HTMLElement
    expect(note).toHaveTextContent('Showing the newest 500 events. 700 older events left this view.')
    expect(container.querySelectorAll('.as-assistant')).toHaveLength(500)
    expect(screen.getByText('reply 1199')).toBeInTheDocument()
    expect(screen.getByText('reply 700')).toBeInTheDocument()
    expect(screen.queryByText('reply 699')).toBeNull()
    expect(container.querySelector('.as-bar')).toHaveTextContent('500 events loaded, following live')
    expect(h?.unmatched()).toEqual([])
  })

  it('the raw view shows the same 500 rows and the same note', async () => {
    const { container } = await mountLive(1200)
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-event-row]'))
    expect(rows).toHaveLength(500)
    expect(rows[0].dataset.off).toBe(String(70000))
    expect(rows[499].dataset.off).toBe(String(119900))
    expect(container.querySelector('.as-ring')).toHaveTextContent('Showing the newest 500 events. 700 older events left this view.')
  })

  it('a feed that fits the ring says nothing about a cut', async () => {
    const { container } = await mountLive(300)
    expect(container.querySelectorAll('.as-assistant')).toHaveLength(299)
    expect(container.querySelector('.as-ring')).toBeNull()
    expect(container).not.toHaveTextContent('Showing the newest')
  })

  it('"Load 100 earlier events" is still offered where the ring cut', async () => {
    await mountLive(1200)
    expect(screen.getByRole('button', { name: 'Load 100 earlier events' })).toBeInTheDocument()
  })
})

describe('following and Jump to latest on a live tail', () => {
  it('follows the newest event while the reader is at the bottom, and shows no button', async () => {
    h = routeFetch(liveSession(300))
    const { container } = render(<AgentSession sessionId={SID} />)
    await settle(0)
    const box = container.querySelector('.as-scroll') as HTMLElement
    const pos = measure(box, 1600) // at the bottom
    fireEvent.scroll(box)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
    await settle(3000) // two more pages arrive
    expect(pos.top()).toBe(2000)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
    expect(screen.getByText('reply 299')).toBeInTheDocument()
  })

  it('a reader who scrolled up is left where they are, gets Jump to latest, and the button takes them to the newest', async () => {
    h = routeFetch(liveSession(300))
    const { container } = render(<AgentSession sessionId={SID} />)
    await settle(0)
    const box = container.querySelector('.as-scroll') as HTMLElement
    const pos = measure(box, 100) // far from the bottom
    fireEvent.scroll(box)
    // a live session that the reader is not at the bottom of: the button is there, before anything new arrives
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument()
    await settle(3000)
    expect(pos.top()).toBe(100) // not dragged to the bottom while reading
    expect(screen.getByRole('button', { name: /Jump to latest \(\d+ new\)/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }))
    expect(pos.top()).toBe(2000)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })

  it('a session that is not live shows no button to a reader who scrolled up (there is no tail to jump to)', async () => {
    h = routeFetch(liveSession(100, false))
    const { container } = render(<AgentSession sessionId={SID} />)
    await settle(0)
    const box = container.querySelector('.as-scroll') as HTMLElement
    measure(box, 100)
    fireEvent.scroll(box)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })
})

describe('a tool call with no result in a window that stops short of the end', () => {
  it('is Not loaded, not Running and not Interrupted', async () => {
    // five pages back from the tail make 600 events: the ring keeps the oldest 500 and the newest end (with the result) is out
    const tool = event(450, { type: 'assistant', uuid: 'a450', message: { id: 'm450', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_edge', name: 'Bash', input: { command: 'ls' } }] } })
    const pageAt = (from: number, to: number): TranscriptEvent[] => Array.from({ length: to - from }, (_, k) => (from + k === 450 ? tool : at(from + k)))
    h = routeFetch({
      [url('limit=100')]: page({ session_id: SID, live: false, events: pageAt(500, 600), next_after: endOf(600), prev_before: endOf(500) }),
      [url(`before=${endOf(500)}&limit=100`)]: page({ session_id: SID, events: pageAt(400, 500), prev_before: endOf(400) }),
      [url(`before=${endOf(400)}&limit=100`)]: page({ session_id: SID, events: pageAt(300, 400), prev_before: endOf(300) }),
      [url(`before=${endOf(300)}&limit=100`)]: page({ session_id: SID, events: pageAt(200, 300), prev_before: endOf(200) }),
      [url(`before=${endOf(200)}&limit=100`)]: page({ session_id: SID, events: pageAt(100, 200), prev_before: endOf(100) }),
      [url(`before=${endOf(100)}&limit=100`)]: page({ session_id: SID, events: pageAt(0, 100), prev_before: null }),
    })
    const { container } = render(<AgentSession sessionId={SID} />)
    await settle(0)
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: /earlier events/ }))
      await settle(0)
    }
    expect(screen.getByText('Showing an older window. Jump to latest reloads the tail.')).toBeInTheDocument()
    const card = container.querySelector('.as-tool') as HTMLElement
    expect(card).toHaveAttribute('data-status', 'unloaded')
    expect(card.querySelector('.as-status')).toHaveTextContent('Not loaded')
    expect(card.querySelector('.as-spin')).toBeNull()
  })
})
