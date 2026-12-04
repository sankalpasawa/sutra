import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'

/** vite dev / tests (!LIVE): the composer attaches files with no network (RULE 1), and the project
 *  picker routes to a project page without touching the backend. */
describe('StartScreen composer attachments + project picker (!LIVE)', () => {
  function renderScreen(): void {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
  }

  it('attaches a picked file as a chip (ready, no network) and removes it', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    renderScreen()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['hello'], 'brief.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByText('brief.pdf')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove brief.pdf' }))
    expect(screen.queryByText('brief.pdf')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('shows the project picker and switches the heading when a project is chosen', () => {
    renderScreen()
    // the default prompt and the "or pick a project" control
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /pick a project/i }))
    const menu = screen.getByRole('menu', { name: /where this goes/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Q3 pricing website' }))
    // the heading now names the project
    expect(screen.getByRole('button', { name: /Q3 pricing website/ })).toBeInTheDocument()
    expect(screen.getByText(/What should we make in/)).toBeInTheDocument()
  })

  it('keeps the output-type pick and the scope menu on the composer', () => {
    renderScreen()
    expect(screen.getByLabelText('What should we make?')).toBeInTheDocument() // the output select
    expect(screen.getByRole('button', { name: /all projects/i })).toBeInTheDocument()
  })
})
