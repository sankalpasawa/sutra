/** Attention keeps itself live off the invalidation stream (GET /api/events, SSE).
 *
 *  The old front door refetched on the same frames (home.js SutraEvents): a card must appear and
 *  settle without the owner reloading. `useAttention` subscribes with the server-side topic filter
 *  and re-reads BOTH feeds (GET /api/needs-you, GET /api/heads-up) on a frame it cares about —
 *  needs_you.changed, chat.message, chat.choice, task.updated, chart.approval and the project/node
 *  ones (hooks/useAttention.ts ATTENTION_EVENTS / ATTENTION_TOPICS; the stream itself
 *  api/events.ts, sutra_app/orchestrator events feed).
 *
 *  These are reads only — no write is made here.
 */
import { render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { AttentionScreen } from '../screens/AttentionScreen'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const need = (id: number, text: string) => ({
  message_id: id,
  session_id: 'cs_dept_landing',
  kind: 'question',
  dept_id: 'landing',
  dept_name: 'Landing page',
  text,
  options: [],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 60,
  stale: false,
})

/** The one stream the screen opens, with the listeners the app registered on it. */
class FakeEventSource {
  static opened: FakeEventSource[] = []
  readonly url: string
  closed = false
  private readonly listeners = new Map<string, Array<(e: Event) => void>>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.opened.push(this)
  }
  addEventListener(type: string, fn: (e: Event) => void): void {
    const found = this.listeners.get(type) ?? []
    found.push(fn)
    this.listeners.set(type, found)
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn))
  }
  close(): void {
    this.closed = true
  }
  /** What the server pushing one frame looks like to the page. */
  emit(type: string, data: unknown = {}): void {
    const frame = new MessageEvent(type, { data: JSON.stringify(data), lastEventId: '7' })
    for (const fn of this.listeners.get(type) ?? []) fn(frame)
  }
  types(): string[] {
    return [...this.listeners.keys()]
  }
}

describe('Attention refetches on the live stream', () => {
  let calls: string[] = []
  let needs: unknown[] = []

  beforeEach(() => {
    calls = []
    needs = [need(51, 'What headline should the hero use?')]
    FakeEventSource.opened = []
    vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource)
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/api/needs-you') return Promise.resolve(json(200, needs))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  async function open(): Promise<FakeEventSource> {
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    await screen.findByRole('heading', { name: 'What headline should the hero use?' })
    const stream = FakeEventSource.opened[0]
    expect(stream).toBeDefined()
    return stream
  }
  /** The list of teams reads the questions too, so only the heads-up is counted exactly; a question is read again when its count went up. */
  const reads = (path: string): number => calls.filter((c) => c === `GET ${path}`).length

  it('opens ONE stream, the shared one (no topics query: the hook filters for itself)', async () => {
    const stream = await open()
    expect(FakeEventSource.opened).toHaveLength(1)
    expect(stream.url).toBe('/api/events')
    expect(stream.types()).toContain('needs_you.changed')
    expect(stream.types()).toContain('chat.message')
  })

  it('a needs_you.changed frame re-reads both feeds, and the new card appears by itself', async () => {
    const stream = await open()
    const before = reads('/api/needs-you')
    expect(reads('/api/heads-up')).toBe(1)

    // the server now has one more thing waiting, and says so on the stream
    needs = [need(51, 'What headline should the hero use?'), need(77, 'Which logo should we use?')]
    await act(async () => {
      stream.emit('needs_you.changed', { count: 2 })
    })

    await waitFor(() => expect(reads('/api/heads-up')).toBe(2))
    expect(reads('/api/needs-you')).toBeGreaterThan(before)
    expect(await screen.findByText('Which logo should we use?')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2 things need you.' })).toBeInTheDocument()
  })

  it('a chat.message frame re-reads too (an answer settles a card)', async () => {
    const stream = await open()
    const before = reads('/api/needs-you')
    needs = []
    await act(async () => {
      stream.emit('chat.message', { session_id: 'cs_dept_landing' })
    })
    await waitFor(() => expect(reads('/api/needs-you')).toBeGreaterThan(before))
    // the card is gone with the re-read, and so is the headline's number
    expect(await screen.findByText('Nothing needs you.')).toBeInTheDocument()
    expect(screen.queryByText('What headline should the hero use?')).not.toBeInTheDocument()
  })

  it('a frame the front door does not care about reads nothing again', async () => {
    const stream = await open()
    const before = calls.length
    await act(async () => {
      stream.emit('usage.recorded', { usd: 1 })
      stream.emit('connector.health', { ok: true })
    })
    expect(calls.slice(before)).toEqual([])
  })
})
