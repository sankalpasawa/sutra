import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { StartScreen } from '../screens/StartScreen'

describe('Sidebar', () => {
  it('renders brand, nav and the project groups (closed), with no sample project and no sample count', () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    expect(screen.getByText('Sutra Pro')).toBeInTheDocument()
    expect(screen.getByText('New project')).toBeInTheDocument()
    expect(screen.getByText('Library')).toBeInTheDocument()
    expect(screen.getByText('Vault')).toBeInTheDocument()
    // every group starts closed; vite dev / tests read no team, so nothing is drawn under it
    expect(screen.getByRole('button', { name: 'All projects' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Gmail to Slack digest agent')).not.toBeInTheDocument()
    // the attention badge reflects the live /api/needs-you count (0 until a run raises something): no dot at 0
    expect(document.querySelector('.navrow .badge-dot')).toBeNull()
  })
})

describe('StartScreen', () => {
  it('shows the chat-first prompt and keeps Start disabled until there is text', () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Start/ })).toBeDisabled()
  })
})
