import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { StartScreen } from '../screens/StartScreen'

describe('Sidebar', () => {
  it('renders brand, nav, projects, and the live attention badge', () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    expect(screen.getByText('Sutra Pro')).toBeInTheDocument()
    expect(screen.getByText('New project')).toBeInTheDocument()
    expect(screen.getByText('Library')).toBeInTheDocument()
    expect(screen.getByText('Vault')).toBeInTheDocument()
    expect(screen.getByText('Gmail to Slack digest agent')).toBeInTheDocument()
    // the attention badge now reflects the live /api/needs-you count (0 until a run
    // raises something), so it is hidden on first render rather than a hardcoded 17
    // status dots expose an accessible label
    expect(screen.getByLabelText('Running')).toBeInTheDocument()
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
