/** The Atom log following the `atom.updated` frames of the invalidation stream with ONE coalesced read, in the SERVED app (live harness: EXACT
 *  method + URL, inert EventSource whose frames the test pushes). The pager's read of the window below is tested in logs-paging.test.tsx.
 *
 *  The routes:
 *    GET /api/ops/info                          sutra_app/orchestrator/api/system.py   {atom_log: {rows, last_seq}} — where the window starts
 *    GET /api/atoms/log?after=<n>&limit=500     sutra_app/orchestrator/api/atoms.py:44 AtomLogRow[] in seq order
 *    GET /api/events?topics=atom                sutra_app/orchestrator/api/events.py   the SSE invalidation feed
 *
 *  Timers are faked: the 1 s gather window of a burst is stepped, never waited for. */
import { act } from 'react'
import { screen } from '@testing-library/react'
import { atomLogRoutes, atomRow } from '../test/fixtures/atomLog'
import type { WireRow } from '../test/fixtures/atomLog'
import type { Harness } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

/** last_seq 1500: the first load starts above seq 500. */
const NEWEST = [atomRow(1499, { goal: 'the cart total matches the line items' }), atomRow(1500, { goal: 'the checkout test passes' })]

const logReads = (h: Harness): string[] => h.calls().filter((c) => c.url.startsWith('/api/atoms/log')).map((c) => c.url)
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
})
afterEach(() => {
  closeLogs()
  vi.useRealTimers()
})

async function open(held: WireRow[]): Promise<Harness> {
  const h = await openLogs(atomLogRoutes(held, [500, 1500]))
  await settle()
  return h
}

describe('the Atom log follows atom.updated', () => {
  it('opens one stream for the atom topic', async () => {
    const h = await open(NEWEST)
    expect(h.streams()).toContain('/api/events?topics=atom')
    expect(seqs()).toEqual([1500, 1499])
  })

  it('reads the newer rows ONCE for a burst of frames, 1 s after the first, and shows them', async () => {
    const held = [...NEWEST]
    const h = await open(held)
    expect(logReads(h)).toEqual(['/api/atoms/log?after=500&limit=500'])

    // three closes in a row while the page is open, then the engine has one more row
    held.push(atomRow(1501, { goal: 'the booking page is live' }))
    await act(async () => {
      h.emit('atom.updated', { seq: 1501 })
      h.emit('atom.updated', { seq: 1501 })
      h.emit('atom.updated', { seq: 1501 })
    })
    expect(logReads(h)).toHaveLength(1) // still gathering

    // the window is exactly 1000 ms from the FIRST frame: one ms short, nothing is read; at 1000 ms, one read
    await tick(999)
    expect(logReads(h)).toHaveLength(1)
    await tick(1)
    expect(logReads(h)).toEqual(['/api/atoms/log?after=500&limit=500', '/api/atoms/log?after=1500&limit=500'])
    expect(seqs()).toEqual([1501, 1500, 1499])
    expect(screen.getByText('the booking page is live')).toBeInTheDocument()
  })

  it('a later frame inside the window does not push the read back: it stays 1 s after the FIRST frame', async () => {
    const held = [...NEWEST]
    const h = await open(held)
    held.push(atomRow(1501, { goal: 'the booking page is live' }))
    await act(async () => {
      h.emit('atom.updated', { seq: 1501 })
    })
    await tick(600)
    await act(async () => {
      h.emit('atom.updated', { seq: 1501 })
    })
    await tick(399)
    expect(logReads(h)).toHaveLength(1)
    await tick(1)
    expect(logReads(h)).toEqual(['/api/atoms/log?after=500&limit=500', '/api/atoms/log?after=1500&limit=500'])
  })

  it('a frame that adds no row leaves the rows alone', async () => {
    const h = await open(NEWEST)
    await act(async () => {
      h.emit('atom.updated', { seq: 1500 })
    })
    await tick(1000)
    expect(logReads(h)).toEqual(['/api/atoms/log?after=500&limit=500', '/api/atoms/log?after=1500&limit=500'])
    expect(seqs()).toEqual([1500, 1499])
  })
})
