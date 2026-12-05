/** Raw AI chat: `/raw?team=<dept>&run=<run>` (what the legacy `/d/<team>/raw?run=` page redirects to, lib/routes.ts `rawRoute`) lands on that
 *  team's call list for that run. The team and the run are separate parameters: the run is never read as the team.
 *
 *  Every request is an EXACT `METHOD path?query` (src/test/liveHarness.ts). Nothing here starts a run or a model call. */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { Link } from 'react-router-dom'
import { callRow, callsPage, closeRaw, openRaw } from '../test/openRaw'

afterEach(() => {
  cleanup()
  closeRaw()
})

const asked = (h: { calls(): { method: string; url: string }[] }, prefix: string): string[] =>
  h.calls().filter((c) => c.url.startsWith(prefix)).map((c) => `${c.method} ${c.url}`)

describe('/raw?team=&run=', () => {
  it('opens that team\'s call list for that run: the first calls read is dept=web-design&run=j2-1 at offset 0, limit 50', async () => {
    const h = await openRaw(
      {
        'GET /api/departments': [{ id: 'web-design', name: 'Web design' }, { id: 'ops', name: 'Ops' }],
        'GET /api/runlist?dept=web-design': { live: '', runs: [{ id: 'j2-1', title: 'Launch', status: 'done' }] },
        'GET /api/calls?dept=web-design&run=j2-1&offset=0&limit=50': callsPage([callRow(1)], { run: 'j2-1' }),
      },
      '/raw?team=web-design&run=j2-1',
    )
    await screen.findByText('#1')
    expect(asked(h, '/api/calls')).toEqual(['GET /api/calls?dept=web-design&run=j2-1&offset=0&limit=50'])
    expect(screen.getByLabelText('Team')).toHaveValue('web-design')
    expect(screen.getByLabelText('Run')).toHaveValue('j2-1')
    expect(h.unmatched()).toEqual([])
  })

  it('a bare /raw asks for the first team\'s current run (no run in the query)', async () => {
    const h = await openRaw({
      'GET /api/departments': [{ id: 'ops', name: 'Ops' }],
      'GET /api/runlist?dept=ops': { live: 'j2-5', runs: [] },
      'GET /api/calls?dept=ops&offset=0&limit=50': callsPage([callRow(4)]),
    })
    await screen.findByText('#4')
    expect(asked(h, '/api/calls')).toEqual(['GET /api/calls?dept=ops&offset=0&limit=50'])
    expect(h.unmatched()).toEqual([])
  })

  it('following a link to another team and run while the screen is open re-reads that list from page 1', async () => {
    const h = await openRaw(
      {
        'GET /api/departments': [{ id: 'web', name: 'Web' }, { id: 'ops', name: 'Ops' }],
        'GET /api/runlist?dept=web': { live: '', runs: [] },
        'GET /api/runlist?dept=ops': { live: '', runs: [{ id: 'j2-9', title: 'Older', status: 'done' }] },
        'GET /api/calls?dept=web&run=j2-1&offset=0&limit=50': callsPage([callRow(1)]),
        'GET /api/calls?dept=ops&run=j2-9&offset=0&limit=50': callsPage([callRow(9)]),
      },
      '/raw?team=web&run=j2-1',
      <Link to="/raw?team=ops&run=j2-9">go to ops</Link>,
    )
    await screen.findByText('#1')
    fireEvent.click(screen.getByText('go to ops'))
    await screen.findByText('#9')
    await waitFor(() => expect(screen.getByLabelText('Team')).toHaveValue('ops'))
    expect(asked(h, '/api/calls')).toEqual([
      'GET /api/calls?dept=web&run=j2-1&offset=0&limit=50',
      'GET /api/calls?dept=ops&run=j2-9&offset=0&limit=50',
    ])
    expect(h.unmatched()).toEqual([])
  })
})
