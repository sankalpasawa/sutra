/** Raw AI chat: the call list is paged with the shared numbered pager (no "Show more"), the pager counts the MATCHING calls, a search
 *  starts again at page 1, a picked call survives a page turn only if it is on the new page, and the live tail is polled while the run lives.
 *
 *  Every request is an EXACT `METHOD path?query` in a harness table (src/test/liveHarness.ts): a request off the table fails the test.
 *  Nothing here starts a run or a model call; every answer is a stub. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { callRow, callsPage, closeRaw, fullCall, openRaw } from '../test/openRaw'

afterEach(() => {
  cleanup()
  closeRaw()
})

const rows = (from: number, n: number): Record<string, unknown>[] => Array.from({ length: n }, (_, i) => callRow(from + i))
const list = (): HTMLElement => screen.getByRole('navigation', { name: 'AI calls' })
const ids = (): string[] => within(list()).getAllByText(/^#\d+$/).map((e) => e.textContent ?? '')
const calls = (h: { calls(): { method: string; url: string }[] }): string[] =>
  h.calls().filter((c) => c.url.startsWith('/api/calls')).map((c) => `${c.method} ${c.url}`)

const BASE = {
  'GET /api/departments': [{ id: 'web', name: 'Web' }],
  'GET /api/runlist?dept=web': { live: 'r1', runs: [{ id: 'r1', title: 'Launch', status: 'done' }] },
}
const P1 = 'GET /api/calls?dept=web&run=r1&offset=0&limit=50'
const P2 = 'GET /api/calls?dept=web&run=r1&offset=50&limit=50'

describe('the call list pages with the shared pager', () => {
  it('reads page 1, then page 2 at offset 50; page 2 REPLACES the rows and there is no Show more', async () => {
    const h = await openRaw(
      {
        ...BASE,
        [P1]: callsPage(rows(1, 50), { total: 130, matched: 130 }),
        [P2]: callsPage(rows(51, 50), { total: 130, matched: 130, offset: 50 }),
      },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('#1')
    expect(ids()).toHaveLength(50)
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('#51')

    expect(calls(h)).toEqual([P1, P2])
    expect(ids()).toHaveLength(50) // not 100: the rows of page 1 are gone
    expect(ids()[0]).toBe('#51')
    expect(within(list()).queryByText('#1')).toBeNull()
    expect(h.unmatched()).toEqual([])
  })

  it('counts the MATCHING calls in the pager ("1–50 of 130"), not every call of the run', async () => {
    await openRaw(
      { ...BASE, [P1]: callsPage(rows(1, 50), { total: 200, matched: 130 }) },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('#1')
    const pager = list().querySelector('.ui-pager-count')
    expect(pager).toHaveTextContent('1–50 of 130')
    expect(pager).not.toHaveTextContent('200')
  })

  it('the page-size picker re-reads with that limit, from page 1', async () => {
    const h = await openRaw(
      {
        ...BASE,
        [P1]: callsPage(rows(1, 50), { total: 130 }),
        [P2]: callsPage(rows(51, 50), { total: 130, offset: 50 }),
        'GET /api/calls?dept=web&run=r1&offset=0&limit=25': callsPage(rows(1, 25), { total: 130, limit: 25 }),
      },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('#1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('#51')
    fireEvent.change(screen.getByLabelText('Calls per page'), { target: { value: '25' } })
    await waitFor(() => expect(ids()).toHaveLength(25))
    expect(calls(h).at(-1)).toBe('GET /api/calls?dept=web&run=r1&offset=0&limit=25')
    expect(h.unmatched()).toEqual([])
  })

  it('a search adds q and starts again at page 1 (not at the page it was on)', async () => {
    const h = await openRaw(
      {
        ...BASE,
        [P1]: callsPage(rows(1, 50), { total: 130 }),
        [P2]: callsPage(rows(51, 50), { total: 130, offset: 50 }),
        'GET /api/calls?dept=web&run=r1&q=x&offset=0&limit=50': callsPage(rows(7, 3), { total: 130, matched: 3, q: 'x' }),
      },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('#1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('#51')

    fireEvent.change(screen.getByLabelText('Search prompts and replies'), { target: { value: 'x' } })
    await waitFor(() => expect(ids()).toEqual(['#7', '#8', '#9']))

    expect(calls(h)).toEqual([P1, P2, 'GET /api/calls?dept=web&run=r1&q=x&offset=0&limit=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('picking another run from page 2 starts that run at page 1', async () => {
    const h = await openRaw(
      {
        ...BASE,
        'GET /api/runlist?dept=web': { live: 'r1', runs: [{ id: 'r1', title: 'Launch', status: 'done' }, { id: 'r2', title: 'Older', status: 'done' }] },
        [P1]: callsPage(rows(1, 50), { total: 130 }),
        [P2]: callsPage(rows(51, 50), { total: 130, offset: 50 }),
        'GET /api/calls?dept=web&run=r2&offset=0&limit=50': callsPage(rows(200, 2), { run: 'r2' }),
      },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('#1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('#51')
    await waitFor(() => expect(within(screen.getByLabelText('Run')).getByRole('option', { name: 'Older' })).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Run'), { target: { value: 'r2' } })
    await screen.findByText('#200')
    expect(calls(h)).toEqual([P1, P2, 'GET /api/calls?dept=web&run=r2&offset=0&limit=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('a picked call stays picked only while it is on the page shown: a page turn that drops it clears the selection', async () => {
    await openRaw(
      {
        ...BASE,
        [P1]: callsPage(rows(1, 50), { total: 130 }),
        [P2]: callsPage(rows(51, 50), { total: 130, offset: 50 }),
        'GET /api/call?dept=web&run=r1&id=3': fullCall(3),
      },
      '/raw?team=web&run=r1',
    )
    fireEvent.click((await screen.findByText('#3')).closest('button') as HTMLButtonElement)
    await screen.findByText('SYSTEM PROMPT')

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('#51')
    await waitFor(() => expect(screen.getByText(/Pick a call on the left/)).toBeInTheDocument())
    expect(screen.queryByText('SYSTEM PROMPT')).toBeNull()
  })
})

describe('the live tail', () => {
  it('while the run is live it polls GET /api/agent-live?dept=web&run=r1 and shows the writing agent', async () => {
    const h = await openRaw(
      {
        ...BASE,
        [P1]: callsPage(rows(1, 2), { live: true }),
        'GET /api/agent-live?dept=web&run=r1': { at: 1, run: 'r1', live: true, agents: { 'W-2': { call: 7, text: 'drafting the brief', tool: 'write_file', tools: 1 } } },
      },
      '/raw?team=web&run=r1',
    )
    await screen.findByText('drafting the brief', {}, { timeout: 4000 })
    expect(h.calls().filter((c) => c.url.startsWith('/api/agent-live')).map((c) => c.url)[0]).toBe('/api/agent-live?dept=web&run=r1')
    expect(h.unmatched()).toEqual([])
  }, 10000)
})
