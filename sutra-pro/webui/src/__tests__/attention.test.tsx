import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AttentionScreen } from '../screens/AttentionScreen'

// vite dev / tests (!LIVE): the screen renders the synchronous mock (useAttention). The old
// behaviour — group by project and navigate away to answer — was replaced by answering in
// place; this asserts the new front door. The live path has its own suite (attention-live).
describe('AttentionScreen (vite dev / tests)', () => {
  function renderScreen(): void {
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
  }

  it('shows the Needs you cards with their question text and options as buttons', () => {
    renderScreen()
    expect(screen.getByRole('heading', { name: 'Attention', level: 1 })).toBeInTheDocument()

    // a team question, answered IN PLACE (no navigation) — its options are buttons on the card
    expect(screen.getByText(/two threads looked urgent/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep working' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take it as it is' })).toBeInTheDocument()

    // an approval card shows its own decision options
    expect(screen.getByText('Add a new team, Pulse, to your org?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
  })

  it('shows the heads-up and finished lanes', () => {
    renderScreen()
    expect(screen.getByRole('heading', { name: 'Heads up' })).toBeInTheDocument()
    expect(screen.getByText(/Sorting ran into a problem/)).toBeInTheDocument()
    expect(screen.getByText(/Research has gone quiet/)).toBeInTheDocument()
    // the finished lane lists each team's completed task by its title
    fireEvent.click(screen.getByRole('button', { name: /^Finished lately \(\d+\)$/ }))
    expect(screen.getByText('Build the digest')).toBeInTheDocument()
  })
})
