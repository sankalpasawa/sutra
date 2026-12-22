import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { libraryPage } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'

describe('LibraryScreen', () => {
  it('renders the heading and its three tabs (the served list is stubbed; no mock card appears)', async () => {
    const net = routeFetch({ 'GET /api/vault/library?kind=skill&offset=0&limit=12': libraryPage('skill', [], 0, 0, 12) })
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Skills', 'Catalog', 'Rules'])
    expect(await screen.findByText('No skills yet.')).toBeInTheDocument()
    expect(screen.queryByText('Money movement')).toBeNull()
    net.restore()
  })
})
