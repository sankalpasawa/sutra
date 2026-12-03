import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { ProjectScreen } from '../screens/ProjectScreen'

describe('LibraryScreen', () => {
  it('renders templates and skills with their rule tags', () => {
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Templates')).toBeInTheDocument()
    expect(screen.getByText('Skills')).toBeInTheDocument()
    expect(screen.getByText('Money movement')).toBeInTheDocument()
    expect(screen.getAllByText('always').length).toBeGreaterThan(0)
  })
})

describe('ProjectScreen', () => {
  it('renders the header, the five agents, the work tab and the chat', () => {
    render(
      <MemoryRouter initialEntries={['/project/gmail-slack']}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Gmail to Slack digest agent' })).toBeInTheDocument()
    expect(screen.getByText('Coordination')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'The work' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
  })
})
