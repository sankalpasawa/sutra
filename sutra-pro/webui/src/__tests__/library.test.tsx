import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'

describe('LibraryScreen search', () => {
  it('filters live — a skill term hides the templates group', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByText('Templates')).toBeInTheDocument()
    expect(screen.getByText('Money movement')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: /search templates/i }), {
      target: { value: 'movement' },
    })

    // the matching skill stays; no template matches, so that group disappears
    expect(screen.getByText('Money movement')).toBeInTheDocument()
    expect(screen.queryByText('Templates')).not.toBeInTheDocument()
  })

  it('shows an empty state when nothing matches', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('searchbox', { name: /search templates/i }), {
      target: { value: 'zzzznomatch' },
    })
    expect(screen.getByText(/no templates or skills match/i)).toBeInTheDocument()
  })
})
