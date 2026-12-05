import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch } from '../test/liveHarness'

describe('StartScreen composer', () => {
  it('opens the scope menu and changes the scope', () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /all projects/i }))
    const menu = screen.getByRole('menu', { name: /where this project lives/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'People & HR' }))
    // the chip now reflects the chosen scope and the menu has closed
    expect(screen.getByRole('button', { name: /people & hr/i })).toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  /** RULE 1: the scope chip writes PUT /api/sections in the served app only. Outside it (vite dev,
   *  these tests) the sections document is the mock, held in the page — nothing is written anywhere.
   *  The write itself is proved against the live path in start-scope-live.test.tsx. The screen's
   *  own reads (the budget default and the org chat) are the only requests; the table is exact. */
  it('writes nothing when the scope is chosen outside the served app', () => {
    const h = routeFetch({
      'GET /api/engine/settings': { effective: { usd_budget: 20 } },
      'GET /api/chats/cs_org': { id: 'cs_org', node_id: 'root', kind: 'org', title: 'Sutra', writable: true, status: 'active', last_message_id: 0 },
      'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: [], next_after: 0 },
    })
    try {
      render(
        <MemoryRouter>
          <StartScreen />
        </MemoryRouter>,
      )
      fireEvent.click(screen.getByRole('button', { name: /all projects/i }))
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'People & HR' }))

      // the pick landed on the chip, and nothing was written
      expect(screen.getByRole('button', { name: /people & hr/i })).toBeInTheDocument()
      expect(h.calls().filter((c) => c.method !== 'GET')).toEqual([])
      expect(h.unmatched()).toEqual([])
    } finally {
      h.restore()
    }
  })

  it('disables submit until there is a brief', () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    const send = screen.getByRole('button', { name: 'Start' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), {
      target: { value: 'a café website' },
    })
    expect(send).not.toBeDisabled()
  })
})
