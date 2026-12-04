/** The Atom log's two live behaviours in the SERVED app (LIVE on): "Load older rows", and the log
 *  following the `atom.updated` frames of the invalidation stream with ONE coalesced read.
 *
 *  The routes:
 *    GET /api/ops/info    sutra_app/orchestrator/api/system.py   {atom_log: {rows, last_seq}} — where the window starts
 *    GET /api/atoms/log?after=&limit=   sutra_app/orchestrator/api/atoms.py:44   AtomLogRow[] in seq order
 *    GET /api/events?topics=atom        sutra_app/orchestrator/api/events.py     the SSE invalidation feed
 *
 *  Timers are faked: the 1 s gather window of a burst is stepped, never waited for. */
import { act } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LogsScreen } from '../screens/LogsScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

/** AtomLogRow (orchestrator/models.py:673-681) with a LedgerRow body (library/atom.py:748-768). */
function row(seq: number, goal: string) {
  const at = 1793786412 + seq * 60
  return {
    seq,
    atom_id: `a-5d0c2a9e11-${seq}`,
    node_id: 'shop.audit',
    status: 'closed',
    ts: new Date(at * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: {
      kind: 'atom_ledger_row',
      schema_version: 1,
      atom_id: `a-5d0c2a9e11-${seq}`,
      node_id: 'shop.audit',
      department_id: 'shop',
      session_id: '5d0c2a9e11',
      goal,
      status: 'closed',
      verify: { template: 'named-test', exit_code: 0 },
      attempt: 1,
      model: 'opus',
      effort: null,
      touches: [],
      relevance: null,
      relevance_source: null,
      reason: null,
      ts: at,
    },
  }
}

/** The stream the page opens, with the listeners the app put on it (one per event name). */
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
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn))
  }
  close(): void {
    this.closed = true
  }
  emit(type: string, data: unknown = {}): void {
    const frame = new MessageEvent(type, { data: JSON.stringify(data), lastEventId: '9' })
    for (const fn of this.listeners.get(type) ?? []) fn(frame)
  }
}

/** The window the first load lands on: last_seq 1500, so it starts above seq 500 and older rows exist. */
const LAST_SEQ = 1500
const NEWEST = [row(1499, 'the cart total matches the line items'), row(LAST_SEQ, 'the checkout test passes')]
const OLDER = [row(10, 'the first audit ran'), row(20, 'the refund email is drafted')]

/** Rows the server holds, by seq; a test adds to it to make a live row appear. */
function serve(held: ReturnType<typeof row>[]) {
  const seen: string[] = []
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${url}`)
    const u = new URL(url, 'http://127.0.0.1')
    if (u.pathname === '/api/ops/info') {
      return answerWith({ app: 'Sutra Pro', version: '0.12.0', schema: 41, schema_expected: 41, atom_log: { rows: 1500, last_seq: LAST_SEQ }, live_tasks: 0 })
    }
    if (u.pathname === '/api/atoms/log') {
      const after = Number(u.searchParams.get('after'))
      const limit = Number(u.searchParams.get('limit'))
      return answerWith(held.filter((r) => r.seq > after).slice(0, limit))
    }
    if (u.pathname === '/api/ops/doctor') return answerWith({ ok: true, summary: { ok: 1, warn: 0, fail: 0, skip: 0 }, checks: [], checked_at: null, cached: false, age_s: 0, ttl_s: 30 })
    return answerWith({ error: { code: 'not_found', message: `no route for ${u.pathname}` } }, 404)
  })
  vi.stubGlobal('fetch', f)
  return seen
}

const logReads = (seen: string[]): string[] => seen.filter((c) => c.startsWith('GET /api/atoms/log')).map((c) => c.slice(4))
const seqs = (): number[] => screen.getAllByRole('button', { name: /the details of row/ }).map((b) => Number(b.textContent))

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeEventSource.opened = []
  vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openLog(held: ReturnType<typeof row>[]): Promise<string[]> {
  const seen = serve(held)
  render(
    <MemoryRouter initialEntries={['/logs']}>
      <LogsScreen />
    </MemoryRouter>,
  )
  await settle()
  return seen
}

describe('"Load older rows"', () => {
  it('reads the window below the one loaded and puts those rows under it, then has nothing older to offer', async () => {
    const seen = await openLog([...OLDER, ...NEWEST])
    expect(seqs()).toEqual([1500, 1499])
    expect(logReads(seen)).toEqual(['/api/atoms/log?after=500&limit=500'])
    expect(screen.getByText(/2 of 1,500 rows of the log are loaded/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Load 1,000 older rows' }))
    await settle()

    // the window below: from seq 0 up to the one the first load started above
    expect(logReads(seen)[1]).toBe('/api/atoms/log?after=0&limit=500')
    expect(seqs()).toEqual([1500, 1499, 20, 10])
    expect(screen.queryByRole('button', { name: /older rows/ })).toBeNull()
  })

  it('a failed read keeps the rows on screen and says what failed', async () => {
    const seen = serve([...OLDER, ...NEWEST])
    render(
      <MemoryRouter initialEntries={['/logs']}>
        <LogsScreen />
      </MemoryRouter>,
    )
    await settle()
    expect(seqs()).toEqual([1500, 1499])

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seen.push(`GET ${url}`)
        const u = new URL(url, 'http://127.0.0.1')
        if (u.pathname === '/api/atoms/log') return answerWith({ error: { code: 'internal', message: 'the log could not be read' } }, 500)
        return answerWith({}, 404)
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load 1,000 older rows' }))
    await settle()

    expect(screen.getByText('Older rows could not load (the app answered 500).')).toBeInTheDocument()
    expect(seqs()).toEqual([1500, 1499]) // what was loaded is still there
  })
})

describe('the Atom log follows atom.updated', () => {
  it('opens one stream for the atom topic', async () => {
    await openLog(NEWEST)
    expect(FakeEventSource.opened.map((s) => s.url)).toContain('/api/events?topics=atom')
  })

  it('reads the newer rows ONCE for a burst of frames, 1 s after the first, and shows them', async () => {
    const held = [...NEWEST]
    const seen = await openLog(held)
    const stream = FakeEventSource.opened.find((s) => s.url === '/api/events?topics=atom') as FakeEventSource
    expect(logReads(seen)).toHaveLength(1)

    // three closes in a row while the page is open, then the engine has one more row
    held.push(row(1501, 'the booking page is live'))
    await act(async () => {
      stream.emit('atom.updated', { seq: 1501 })
      stream.emit('atom.updated', { seq: 1501 })
      stream.emit('atom.updated', { seq: 1501 })
    })
    expect(logReads(seen)).toHaveLength(1) // still gathering

    await tick(1000)
    expect(logReads(seen)).toEqual(['/api/atoms/log?after=500&limit=500', '/api/atoms/log?after=1500&limit=500'])
    expect(seqs()).toEqual([1501, 1500, 1499])
    expect(screen.getByText('the booking page is live')).toBeInTheDocument()
  })

  it('a frame that adds no row leaves the rows alone', async () => {
    const seen = await openLog(NEWEST)
    const stream = FakeEventSource.opened.find((s) => s.url === '/api/events?topics=atom') as FakeEventSource
    await act(async () => {
      stream.emit('atom.updated', { seq: 1500 })
    })
    await tick(1000)
    expect(logReads(seen)).toHaveLength(2)
    expect(seqs()).toEqual([1500, 1499])
  })
})
