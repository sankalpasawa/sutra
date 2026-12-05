import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'

describe('ProjectScreen', () => {
  it('renders the header, the project tabs and the chat (mock mode)', () => {
    render(
      <MemoryRouter initialEntries={['/project/gmail-slack']}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Inbox digest agent' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'The work' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Result' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Files' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'How it was made' })).toBeInTheDocument()
  })
})
