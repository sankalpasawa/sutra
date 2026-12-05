import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'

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
   *  these tests) the sections document is the mock, held in the page — nothing is sent anywhere.
   *  The write itself is proved against the live path in start-scope-live.test.tsx. */
  it('opens no connection when the scope is chosen outside the served app', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /all projects/i }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'People & HR' }))

    // the pick landed on the chip, and it landed without a request
    expect(screen.getByRole('button', { name: /people & hr/i })).toBeInTheDocument()
    // the one read the output pick makes (GET /api/engine/settings); nothing else, and no write
    expect((fetchSpy.mock.calls as unknown[][]).map((c) => c[0])).toEqual(['/api/engine/settings'])
    vi.unstubAllGlobals()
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
