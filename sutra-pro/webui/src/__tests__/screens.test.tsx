import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { ProjectScreen } from '../screens/ProjectScreen'
import { libraryPage } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'

describe('LibraryScreen', () => {
  it('renders the heading and its four tabs (the served list is stubbed; no mock card appears)', async () => {
    const net = routeFetch({ 'GET /api/vault/library?kind=template&offset=0&limit=24': libraryPage('template', [], 0, 0, 24) })
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Templates', 'Skills', 'Catalog', 'Rules'])
    expect(await screen.findByText(/No templates yet/)).toBeInTheDocument()
    expect(screen.queryByText('Money movement')).toBeNull()
    net.restore()
  })
})

describe('ProjectScreen', () => {
  it('renders the header, the project tabs and the chat (mock mode)', () => {
    // the header's attention badge reads GET /api/needs-you, answered by exact URL
    const net = routeFetch({ 'GET /api/needs-you': [] })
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
    const stray = net.unmatched()
    net.restore()
    expect(stray).toEqual([])
  })
})
