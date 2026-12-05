/** Raw AI chat, served: the controls, the call list with the writing agents on top, one call opened as a chat, a live agent's reply so far.
 *  Every request is an EXACT `METHOD path?query` in a harness table (src/test/liveHarness.ts); there is no sample data to fall back on. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { callRow, callsPage, closeRaw, fullCall, openRaw } from '../test/openRaw'
import type { RouteTable } from '../test/liveHarness'

afterEach(() => {
  cleanup()
  closeRaw()
})

const LIST = 'GET /api/calls?dept=web&run=r1&offset=0&limit=50'
const TABLE: RouteTable = {
  'GET /api/departments': [{ id: 'web', name: 'Web' }],
  'GET /api/runlist?dept=web': { live: 'r1', runs: [{ id: 'r1', title: 'Launch', status: 'running' }] },
  [LIST]: callsPage([callRow(1), callRow(2, { fn: 'audit' })], { live: true }),
  'GET /api/call?dept=web&run=r1&id=1': fullCall(1),
  'GET /api/agent-live?dept=web&run=r1': { at: 1, run: 'r1', live: true, agents: { 'W-2': { call: 7, text: 'drafting the brief', tool: 'write_file', tools: 1 } } },
}
const ENTRY = '/raw?team=web&run=r1'
const list = (): HTMLElement => screen.getByRole('navigation', { name: 'AI calls' })

describe('RawChatScreen (served)', () => {
  it('shows the team, run and search controls and says the run is live', async () => {
    await openRaw(TABLE, ENTRY)
    expect(screen.getByRole('heading', { name: 'Raw AI chat' })).toBeInTheDocument()
    expect(screen.getByLabelText('Team')).toBeInTheDocument()
    expect(screen.getByLabelText('Run')).toBeInTheDocument()
    expect(screen.getByLabelText('Search prompts and replies')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('live')).toBeInTheDocument())
  })

  it('lists the run\'s AI calls, the writing agents on top', async () => {
    await openRaw(TABLE, ENTRY)
    await screen.findByText('#2')
    expect(within(list()).getAllByText(/^#\d+$/).map((e) => e.textContent)).toEqual(['#1', '#2'])
    await screen.findByText('writing now', {}, { timeout: 4000 })
    expect(within(list()).getAllByRole('button')[0]).toHaveTextContent('writing now') // the live row is first
  }, 10000)

  it('opens the picked call as a chat, with SYSTEM / PROMPT / RAW REPLY and a Copy button each', async () => {
    const h = await openRaw(TABLE, ENTRY)
    fireEvent.click((await screen.findByText('#1')).closest('button') as HTMLButtonElement)
    await screen.findByText('SYSTEM PROMPT')
    expect(screen.getByText('PROMPT')).toBeInTheDocument()
    expect(screen.getByText('RAW REPLY')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Copy the/ })).toHaveLength(3)
    expect(h.calls().filter((c) => c.url.startsWith('/api/call?')).map((c) => c.url)).toEqual(['/api/call?dept=web&run=r1&id=1'])
  })

  it('shows the live agent\'s text so far when its row is picked', async () => {
    await openRaw(TABLE, ENTRY)
    fireEvent.click((await screen.findByText('writing now', {}, { timeout: 4000 })).closest('button') as HTMLButtonElement)
    expect(screen.getByText('REPLY SO FAR')).toBeInTheDocument()
  }, 10000)

  it('a run with no calls says so (no sample rows)', async () => {
    await openRaw({ ...TABLE, [LIST]: callsPage([]) }, ENTRY)
    await screen.findByText('No AI calls in this run yet.')
  })

  it('a failed calls read shows an error with Try again, not rows', async () => {
    await openRaw(
      { ...TABLE, [LIST]: () => new Response(JSON.stringify({ error: { code: 'x', message: 'down' } }), { status: 500 }) },
      ENTRY,
    )
    await screen.findByRole('button', { name: 'Try again' })
    expect(screen.queryByText('#1')).toBeNull()
  })
})
