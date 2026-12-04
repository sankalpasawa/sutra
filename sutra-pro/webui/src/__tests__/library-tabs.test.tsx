import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'

/** The Library shell: the three sections (Templates & Skills, Catalog, Rules) in mock mode (no
 *  backend) — the owner can reach each, and the catalog / rules read their team-scoped mock. */
describe('LibraryScreen sections', () => {
  it('opens on Templates & Skills and keeps that view working', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('tab', { name: 'Templates & Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Templates')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: /search templates/i })).toBeInTheDocument()
  })

  it('switches to the Catalog and shows a team’s finished work (mock)', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Catalog' }))
    // the shared library line and at least one finished artifact card
    expect(screen.getByText('Shared library')).toBeInTheDocument()
    expect(screen.getByText('CSV tidy tool')).toBeInTheDocument()

    // open the program artifact and reach its Human-readable shelf
    fireEvent.click(screen.getByRole('button', { name: /CSV tidy tool/i }))
    fireEvent.click(screen.getByRole('tab', { name: 'Human-readable' }))
    expect(screen.getByRole('button', { name: 'main.py' })).toBeInTheDocument()
  })

  it('switches to Rules and lists the standing rules with Add + Remove (mock)', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Rules' }))
    expect(screen.getByText('Standing rules')).toBeInTheDocument()
    const list = screen.getByRole('list', { hidden: false })
    expect(within(list).getAllByText('Remove').length).toBeGreaterThan(0)
    // adding a rule updates the list in the mock
    fireEvent.change(screen.getByLabelText('The rule'), { target: { value: 'Never skip a backup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText('Never skip a backup')).toBeInTheDocument()
  })
})
