import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const cfg = vi.hoisted(() => ({ live: true }))
vi.mock('../api/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/config')>()
  return {
    ...real,
    get LIVE() {
      return cfg.live
    },
  }
})

import { AgentSession } from '../components/session/AgentSession'
import { rawLine } from '../components/session/RawView'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, assistantText, many, page, tailUrl, userPrompt } from '../test/sessionKit'

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
const writeText = vi.fn()

beforeEach(() => {
  cfg.live = true
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const URL_BASE = `/api/chats/${GOLDEN_SID}/transcript`
const serve = (events = GOLDEN.events, over = {}) => {
  h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN, events, ...over } })
  return h
}
const rows = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-event-row]'))
async function mountRaw(events = GOLDEN.events, over = {}) {
  serve(events, over)
  const utils = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
  await screen.findByRole('list', { name: 'Every event of the session' })
  return utils
}

describe('raw mode: one row per event', () => {
  it('draws every loaded event, in order, as #n  time  type  one-line JSON', async () => {
    const { container } = await mountRaw()
    const list = rows(container)
    expect(list).toHaveLength(GOLDEN.events.length)
    const first = list[0]
    expect(first.querySelector('.as-raw-n')).toHaveTextContent('#1')
    expect(first.querySelector('.as-raw-time')?.textContent).toMatch(/^\d\d:\d\d:\d\d$/)
    expect(first.querySelector('.as-raw-type')).toHaveTextContent('queue-operation')
    expect(list.map((r) => r.querySelector('.as-raw-type')?.textContent)).toEqual([
      'queue-operation',
      'user/text',
      'attachment',
      'assistant/thinking',
      'assistant/text',
      'assistant/tool_use',
      'user/tool_result',
      'assistant/tool_use',
      'user/tool_result',
      'system/stop_hook_summary',
      'assistant/text',
      'future-thing',
      'unparsed',
      'cost-state',
      'last-prompt',
      'custom-title',
    ])
  })

  it("a row's text is the exact compact JSON of its record", async () => {
    const { container } = await mountRaw()
    const list = rows(container)
    GOLDEN.events.forEach((ev, i) => {
      expect(list[i].querySelector('.as-raw-json')?.textContent).toBe(JSON.stringify(ev.raw))
    })
  })

  it('a row opens (click) to its pretty JSON and closes again; aria-expanded follows', async () => {
    const { container } = await mountRaw()
    const row = rows(container)[1]
    const head = row.querySelector('.as-raw-head') as HTMLElement
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(row.querySelector('pre')).toBeNull()
    fireEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(row.querySelector('pre')?.textContent).toBe(JSON.stringify(GOLDEN.events[1].raw, null, 2))
    expect(head.getAttribute('aria-controls')).toBe(row.querySelector('pre')?.id)
    fireEvent.click(head)
    expect(row.querySelector('pre')).toBeNull()
  })

  it('Copy writes exactly the row\'s JSON line', async () => {
    const { container } = await mountRaw()
    const row = rows(container)[4]
    fireEvent.click(within(row).getByRole('button', { name: 'Copy the event 5' }))
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(GOLDEN.events[4].raw))
    await act(async () => {})
    expect(within(row).getByRole('button', { name: 'Copy the event 5' })).toHaveTextContent('Copied')
  })

  it('Copy all writes one JSON line per loaded event', async () => {
    await mountRaw()
    fireEvent.click(screen.getByRole('button', { name: 'Copy all loaded events, one JSON per line' }))
    await act(async () => {})
    const written = writeText.mock.calls[0][0] as string
    const lines = written.split('\n')
    expect(lines).toHaveLength(GOLDEN.events.length)
    expect(lines).toEqual(GOLDEN.events.map((e) => JSON.stringify(e.raw)))
  })

  it('Download is a plain link to the exact jsonl URL', async () => {
    await mountRaw()
    const link = screen.getByRole('link', { name: 'Download' })
    expect(link.getAttribute('href')).toBe(`${URL_BASE}?format=jsonl`)
    expect(link).toHaveAttribute('download')
  })

  it('the cut badge is on a row whose strings were capped, and only there', async () => {
    const { container } = await mountRaw()
    const badges = Array.from(container.querySelectorAll('.as-cut'))
    expect(badges).toHaveLength(1)
    const idx = GOLDEN.events.findIndex((e) => e.cut)
    expect(idx).toBe(6)
    expect(rows(container)[idx].querySelector('.as-cut')).toHaveTextContent('cut')
  })

  it('says what the server withheld, and why a prompt blob is not there', async () => {
    await mountRaw()
    expect(screen.getByText('Withheld: 1 api-request-blob (the prompt as sent; it repeats the conversation)')).toBeInTheDocument()
  })

  it('Wrap flips the wrap class on the list and aria-pressed on the button', async () => {
    const { container } = await mountRaw()
    const list = container.querySelector('.as-raw') as HTMLElement
    const wrap = screen.getByRole('button', { name: 'Wrap' })
    expect(list).not.toHaveClass('as-wrap')
    expect(wrap).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(wrap)
    expect(list).toHaveClass('as-wrap')
    expect(wrap).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(wrap)
    expect(list).not.toHaveClass('as-wrap')
  })

  it('every control has an accessible name', async () => {
    await mountRaw()
    for (const el of screen.getAllByRole('button')) {
      expect((el.getAttribute('aria-label') ?? el.textContent ?? '').trim(), el.outerHTML).not.toBe('')
    }
    expect(screen.getByRole('searchbox', { name: 'Search the loaded events' })).toBeInTheDocument()
  })

  it('the mode switch is the host\'s when it passes onModeChange', async () => {
    serve()
    const onModeChange = vi.fn()
    render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={onModeChange} />)
    await screen.findByRole('list', { name: 'Every event of the session' })
    fireEvent.click(screen.getByRole('button', { name: 'Conversation' }))
    expect(onModeChange).toHaveBeenCalledWith('conversation')
    // the host did not change `mode`, so it is still raw
    expect(screen.getByRole('list', { name: 'Every event of the session' })).toBeInTheDocument()
  })

  it('controlled: when the host changes the mode prop, the view follows', async () => {
    serve()
    const { rerender } = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await screen.findByRole('list', { name: 'Every event of the session' })
    rerender(<AgentSession sessionId={GOLDEN_SID} mode="conversation" onModeChange={() => {}} />)
    expect(screen.getByText('I will read the page first.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Every event of the session' })).toBeNull()
  })

  it('uncontrolled: the switch changes the view with no host', async () => {
    serve()
    render(<AgentSession sessionId={GOLDEN_SID} />)
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(screen.getByRole('list', { name: 'Every event of the session' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Conversation' }))
    expect(screen.getByText('I will read the page first.')).toBeInTheDocument()
  })
})

describe('raw mode: search', () => {
  const events = [
    userPrompt(0, 'a zebra and a Zebra'),
    assistantText(1, 'nothing here'),
    assistantText(2, 'one more ZEBRA'),
  ]

  it('counts every match in the loaded events, marks each, and clearing removes them', async () => {
    const { container } = await mountRaw(events)
    const box = screen.getByRole('searchbox', { name: 'Search the loaded events' })
    fireEvent.change(box, { target: { value: 'zebra' } })
    expect(screen.getByText('3 matches in the loaded events')).toBeInTheDocument()
    const marks = Array.from(container.querySelectorAll('mark.as-mark'))
    expect(marks).toHaveLength(3)
    expect(marks.map((m) => m.textContent)).toEqual(['zebra', 'Zebra', 'ZEBRA'])
    expect(container.querySelectorAll('.as-mark-active')).toHaveLength(1)
    expect(marks[0]).toHaveClass('as-mark-active')
    fireEvent.change(box, { target: { value: '' } })
    expect(container.querySelectorAll('mark')).toHaveLength(0)
    expect(screen.queryByText(/matches in the loaded events/)).toBeNull()
  })

  it('Next and Prev walk the matches (wrapping), one is current at a time', async () => {
    const { container } = await mountRaw(events)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the loaded events' }), { target: { value: 'zebra' } })
    const active = (): string => container.querySelector('.as-mark-active')?.getAttribute('data-match') ?? ''
    expect(active()).toBe('0')
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(active()).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(active()).toBe('0')
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(active()).toBe('2')
  })

  it('one match is "1 match"; none says so and disables the steppers', async () => {
    await mountRaw(events)
    const box = screen.getByRole('searchbox', { name: 'Search the loaded events' })
    fireEvent.change(box, { target: { value: 'nothing here' } })
    expect(screen.getByText('1 match in the loaded events')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'qqq' } })
    expect(screen.getByText('No matches in the loaded events')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled()
  })

  it('"Search the whole session" asks the server (q= last, encoded) and can be cleared', async () => {
    const q = `${URL_BASE}?limit=100&q=big%20zebra`
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ events }),
      [`GET ${q}`]: page({ events: [events[2]] }),
    })
    const { container } = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await screen.findByRole('list', { name: 'Every event of the session' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the loaded events' }), { target: { value: ' big zebra ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search the whole session' }))
    await screen.findByText(/Showing the events of the whole session that match/)
    expect(h.calls().map((c) => c.url)).toEqual([`${URL_BASE}?limit=100`, q])
    expect(rows(container)).toHaveLength(1)
    // the search box stays where it was while the server answered
    expect(screen.getByRole('searchbox', { name: 'Search the loaded events' })).toHaveValue(' big zebra ')
    fireEvent.click(screen.getByRole('button', { name: 'Clear the whole-session search' }))
    await waitFor(() => expect(rows(container)).toHaveLength(3))
    expect(h.calls().map((c) => c.url)).toEqual([`${URL_BASE}?limit=100`, q, `${URL_BASE}?limit=100`])
  })

  it('a whole-session search with no hit says so instead of showing nothing', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ events }),
      [`GET ${URL_BASE}?limit=100&q=qqq`]: page({ events: [] }),
    })
    render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await screen.findByRole('list', { name: 'Every event of the session' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the loaded events' }), { target: { value: 'qqq' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search the whole session' }))
    await screen.findByText('No event matches that search.')
  })
})

/** jsdom has no layout: give the scroll box a size, and let the content height follow the number of rows. */
function fakeLayout(rowHeight = 100, viewport = 400) {
  const sh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
  const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('as-scroll') ? this.querySelectorAll('[data-event-row]').length * rowHeight : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('as-scroll') ? viewport : 0
    },
  })
  return () => {
    if (sh) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', sh)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight
    if (ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', ch)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
  }
}

describe('raw mode: following a live session', () => {
  let undo: () => void = () => {}
  beforeEach(() => {
    undo = fakeLayout()
    vi.useFakeTimers()
  })
  afterEach(() => undo())

  const flush = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  /** A live session whose second poll brings one more event. */
  function liveSession() {
    const first = many(0, 8)
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ live: true, events: first, next_after: 800 }),
      [`GET ${URL_BASE}?after=800&limit=100`]: page({ live: true, events: [userPrompt(8, 'brand new')], next_after: 900 }),
      [`GET ${URL_BASE}?after=900&limit=100`]: page({ live: true, events: [], next_after: 900 }),
    })
  }

  it('at the bottom, a new event scrolls into view; no pill', async () => {
    liveSession()
    const { container } = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await flush(0)
    const box = container.querySelector('.as-scroll') as HTMLElement
    expect(rows(container)).toHaveLength(8)
    expect(box.scrollTop).toBe(800) // opened at the newest event
    await flush(1000)
    expect(rows(container)).toHaveLength(9)
    expect(box.scrollTop).toBe(900)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })

  it('scrolled up, a new event does not move the reader; a Jump to latest pill appears and returns to the tail', async () => {
    liveSession()
    const { container } = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await flush(0)
    const box = container.querySelector('.as-scroll') as HTMLElement
    box.scrollTop = 100
    fireEvent.scroll(box)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull() // nothing new yet
    await flush(1000)
    expect(rows(container)).toHaveLength(9)
    expect(box.scrollTop).toBe(100)
    const pill = screen.getByRole('button', { name: 'Jump to latest (1 new)' })
    fireEvent.click(pill)
    expect(box.scrollTop).toBe(900)
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })

  it('following polls newer events with after= exactly, once a second', async () => {
    liveSession()
    render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    const urls = (): string[] => h!.calls().map((c) => c.url)
    const tail = `${URL_BASE}?limit=100`
    const first = `${URL_BASE}?after=800&limit=100`
    const second = `${URL_BASE}?after=900&limit=100`
    await flush(0)
    expect(urls()).toEqual([tail])
    await flush(999) // t = 999 ms: the second has not passed, so nothing more was asked
    expect(urls()).toEqual([tail])
    await flush(1) // t = 1000 ms: exactly one read of what is newer
    expect(urls()).toEqual([tail, first])
    await flush(999) // t = 1999 ms
    expect(urls()).toEqual([tail, first])
    await flush(1) // t = 2000 ms: one more, from where the last one ended
    expect(urls()).toEqual([tail, first, second])
    await flush(2000) // two more seconds, two more reads, never faster
    expect(urls()).toEqual([tail, first, second, second, second])
    expect(h!.unmatched()).toEqual([])
    expect(h!.streams()).toEqual([]) // no EventSource for the session
  })
})

describe('raw mode: earlier events', () => {
  let undo: () => void = () => {}
  beforeEach(() => {
    undo = fakeLayout()
  })
  afterEach(() => undo())

  it('Load 100 earlier events prepends without moving what the reader is looking at', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ events: many(10, 8), prev_before: 1000, next_after: 1800 }),
      [`GET ${URL_BASE}?before=1000&limit=100`]: page({ events: many(5, 5), prev_before: null }),
    })
    const { container } = render(<AgentSession sessionId={GOLDEN_SID} mode="raw" onModeChange={() => {}} />)
    await screen.findByRole('list', { name: 'Every event of the session' })
    const box = container.querySelector('.as-scroll') as HTMLElement
    box.scrollTop = 50 // reading near the top
    fireEvent.scroll(box)
    fireEvent.click(screen.getByRole('button', { name: 'Load 100 earlier events' }))
    await waitFor(() => expect(rows(container)).toHaveLength(13))
    // five rows of 100 px came in above: the same row is under the reader's eye
    expect(box.scrollTop).toBe(550)
    expect(rows(container)[5].querySelector('.as-raw-json')?.textContent).toBe(rawLine(many(10, 1)[0]))
  })
})
