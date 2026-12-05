/** Raw AI chat in the SERVED app: the debounced server-side search (?q=), the Team and Run pickers, the search words marked in the call
 *  that opens, and the agent tail polled every 2 s while the run is live. (The pager has rawchat-paging.test.tsx.)
 *
 *  Every request is an EXACT `METHOD path?query` in a harness table (src/test/liveHarness.ts): a request off the table fails the test.
 *  Nothing here starts a run or a model call. Timers are faked: the 250 ms search pause and the 2 s poll are stepped, never waited for. */
import { act } from 'react'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callRow, callsPage, closeRaw, fullCall, openRaw } from '../test/openRaw'
import type { Harness, RouteTable } from '../test/liveHarness'

const BASE: RouteTable = {
  'GET /api/departments': [
    { id: 'growth', name: 'Growth' },
    { id: 'ops', name: 'Ops' },
  ],
  'GET /api/runlist?dept=growth': { live: 'j2-9', runs: [{ id: 'j2-9', title: 'Launch', status: 'running' }, { id: 'j2-8', title: 'Older', status: 'done' }] },
  'GET /api/runlist?dept=ops': { live: '', runs: [] },
}
const LIST = 'GET /api/calls?dept=growth&offset=0&limit=50'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  closeRaw()
  vi.useRealTimers()
})

/** Let every effect's promise chain land (no real time passes). */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

/** Step the clock and let what it started land. */
async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await settle()
}

async function open(table: RouteTable): Promise<Harness> {
  const h = await openRaw({ ...BASE, ...table })
  await settle()
  return h
}

const asked = (h: Harness, prefix: string): string[] => h.calls().filter((c) => c.url.startsWith(prefix)).map((c) => `${c.method} ${c.url}`)
const list = (): HTMLElement => screen.getByRole('navigation', { name: 'AI calls' })

describe('the search box: a pause, then the server filters (?q=)', () => {
  it('asks GET /api/calls with q only after the 250 ms pause, and not before', async () => {
    const h = await open({
      [LIST]: callsPage([callRow(1)]),
      'GET /api/calls?dept=growth&q=asha&offset=0&limit=50': callsPage([callRow(1)], { q: 'asha' }),
    })
    expect(asked(h, '/api/calls')).toEqual([LIST])

    fireEvent.change(screen.getByLabelText('Search prompts and replies'), { target: { value: '  asha  ' } })
    await tick(240)
    expect(asked(h, '/api/calls')).toEqual([LIST]) // still inside the pause: nothing was asked

    await tick(20)
    expect(asked(h, '/api/calls')).toEqual([LIST, 'GET /api/calls?dept=growth&q=asha&offset=0&limit=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('one request for a burst of keystrokes: only the last word is asked for', async () => {
    const h = await open({
      [LIST]: callsPage([callRow(1)]),
      'GET /api/calls?dept=growth&q=asha&offset=0&limit=50': callsPage([callRow(1)], { q: 'asha' }),
    })
    const box = screen.getByLabelText('Search prompts and replies')
    for (const value of ['a', 'as', 'ash', 'asha']) {
      fireEvent.change(box, { target: { value } })
      await tick(100)
    }
    await tick(250)
    expect(asked(h, '/api/calls')).toEqual([LIST, 'GET /api/calls?dept=growth&q=asha&offset=0&limit=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('marks the search words in the call it opens and counts the matches', async () => {
    const h = await open({
      [LIST]: callsPage([callRow(1)]),
      'GET /api/calls?dept=growth&q=asha&offset=0&limit=50': callsPage([callRow(1)], { q: 'asha' }),
      'GET /api/call?dept=growth&id=1': fullCall(1),
    })
    fireEvent.change(screen.getByLabelText('Search prompts and replies'), { target: { value: 'asha' } })
    await tick(250)

    fireEvent.click(within(list()).getByText('#1').closest('button') as HTMLButtonElement)
    await settle()

    const chat = screen.getByRole('article', { name: 'The picked call' })
    // "You are Asha." + "Ask asha for the next step" + "Asha says: done" = 3 hits, each marked
    expect(within(chat).getByRole('status')).toHaveTextContent('3 matches')
    expect(within(chat).getAllByText(/^[Aa]sha$/).filter((el) => el.tagName === 'MARK')).toHaveLength(3)
    expect(asked(h, '/api/call?')).toEqual(['GET /api/call?dept=growth&id=1'])
  })
})

describe('the Team and Run pickers', () => {
  it('picking a team re-reads that team\'s runs and calls', async () => {
    const h = await open({ [LIST]: callsPage([callRow(1)]), 'GET /api/calls?dept=ops&offset=0&limit=50': callsPage([callRow(2)]) })
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'ops' } })
    await settle()
    expect(asked(h, '/api/calls')).toEqual([LIST, 'GET /api/calls?dept=ops&offset=0&limit=50'])
    expect(asked(h, '/api/runlist')).toEqual(['GET /api/runlist?dept=growth', 'GET /api/runlist?dept=ops'])
    expect(h.unmatched()).toEqual([])
  })

  it('picking a saved run reads that run; "Current run" drops the run from the query', async () => {
    const h = await open({ [LIST]: callsPage([callRow(1)]), 'GET /api/calls?dept=growth&run=j2-8&offset=0&limit=50': callsPage([callRow(3)]) })
    const run = screen.getByLabelText('Run') as HTMLSelectElement
    expect(within(run).getByRole('option', { name: 'Launch (running)' })).toBeInTheDocument()

    fireEvent.change(run, { target: { value: 'j2-8' } })
    await settle()
    fireEvent.change(run, { target: { value: '' } })
    await settle()
    expect(asked(h, '/api/calls')).toEqual([LIST, 'GET /api/calls?dept=growth&run=j2-8&offset=0&limit=50', LIST])
    expect(h.unmatched()).toEqual([])
  })
})

describe('the live agent tail, polled while the run is live', () => {
  it('reads GET /api/agent-live every 2 s and shows what the agent has written', async () => {
    let text = 'writing the brief'
    const h = await open({
      [LIST]: callsPage([callRow(1)], { live: true }),
      'GET /api/agent-live?dept=growth': () => ({ at: 1, run: 'j2-9', live: true, agents: { 'W-2': { call: 7, text, tool: 'write_file', tools: 1 } } }),
    })
    const tails = (): string[] => asked(h, '/api/agent-live')

    expect(tails()).toHaveLength(0) // nothing polled yet
    await tick(1900)
    expect(tails()).toHaveLength(0)

    await tick(100)
    expect(tails()).toEqual(['GET /api/agent-live?dept=growth'])
    expect(within(list()).getByText('writing now')).toBeInTheDocument()
    expect(within(list()).getByText('writing the brief')).toBeInTheDocument()

    // the next turn of the poll brings the newer text
    text = 'writing the brief and the plan'
    await tick(2000)
    expect(tails()).toHaveLength(2)
    expect(within(list()).getByText('writing the brief and the plan')).toBeInTheDocument()
    expect(h.unmatched()).toEqual([])
  })

  it('a run that is not live is never polled', async () => {
    const h = await open({ [LIST]: callsPage([callRow(1)], { live: false }) })
    await tick(6000)
    expect(asked(h, '/api/agent-live')).toHaveLength(0)
  })
})
