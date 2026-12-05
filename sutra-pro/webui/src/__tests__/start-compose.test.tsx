import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'

/** vite dev / tests (!LIVE): the composer attaches files with no network (RULE 1), and no sample project is offered. */
describe('StartScreen composer attachments (!LIVE)', () => {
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
    // the one read the output pick makes (GET /api/engine/settings); nothing else, and no write
    expect((fetchSpy.mock.calls as unknown[][]).map((c) => c[0])).toEqual(['/api/engine/settings'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove brief.pdf' }))
    expect(screen.queryByText('brief.pdf')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('offers no sample project: with no team read, there is no picker to open (the picker is proven live in start-compose-live)', () => {
    renderScreen()
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pick a project/i })).not.toBeInTheDocument()
  })

  it('keeps the output-type pick and the scope menu on the composer', () => {
    renderScreen()
    expect(screen.getByLabelText('What should we make?')).toBeInTheDocument() // the output select
    expect(screen.getByRole('button', { name: /all projects/i })).toBeInTheDocument()
  })
})
