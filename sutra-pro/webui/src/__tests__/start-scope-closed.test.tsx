import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { bootServed, routeFetch } from '../test/liveHarness'
import { tableFor } from '../test/liveFixtures'
import type { Harness } from '../test/liveHarness'

/** "Everywhere dropdowns should be collapsed by default": the Start composer's scope menu ("Where this project lives") is closed when the
 *  screen opens, whatever the initializer looks like. The static gate (no-default-open.guard.test.ts) reads the source; this one opens the
 *  served screen. Nothing here sends a brief; every read is by exact method + path + query. */

let net: Harness
let unboot: () => void

afterEach(() => {
  net?.restore()
  unboot?.()
  vi.resetModules()
})

describe('Start: the scope menu starts closed', () => {
  it('shows the chip collapsed, with no menu in the page, and opens it only on a click', async () => {
    net = routeFetch({
      ...tableFor(['/api/ops/welcome', '/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200', '/api/needs-you', '/api/decided?limit=20']),
      'GET /api/sections': { version: 1, sections: [{ id: 'sec_cl0001', name: 'Clients', teams: [], collapsed: false }] },
      'GET /api/departments': [{ id: 'landing', name: 'Landing page', node_status: 'idle' }],
      'GET /api/engine/settings': { output_types: [] },
      'GET /api/teams/last': { dept: '' },
    })
    unboot = bootServed()
    vi.resetModules()
    const { StartScreen } = await import('../screens/StartScreen')
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    const chip = await screen.findByRole('button', { name: /^All projects/ })
    expect(chip).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu', { name: /where this project lives/i })).toBeNull()

    fireEvent.click(chip)
    expect(chip).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu', { name: /where this project lives/i })).toBeInTheDocument()
    await waitFor(() => expect(net.unmatched()).toEqual([]))
  })
})
