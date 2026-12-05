import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { templatePage, templates } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

describe('LibraryScreen', () => {
  it('shows the title and a template card from the server (never a sample)', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=template&offset=0&limit=24': templatePage(templates(1, 3), 3, 0, 24) })
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument()
    await screen.findByText('Template 1')
    expect(screen.queryByText('Money movement')).toBeNull()
  })

  it('search shows what the person typed at once but asks the server only after the pause', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=template&offset=0&limit=24': templatePage(templates(1, 3), 3, 0, 24) })
    render(
      <MemoryRouter>
        <LibraryScreen />
      </MemoryRouter>,
    )
    await screen.findByText('Template 1')
    const box = screen.getByRole('searchbox', { name: 'Search templates' })
    fireEvent.change(box, { target: { value: 'pr' } })
    expect(box).toHaveValue('pr')
    expect(h.calls()).toHaveLength(1)
  })
})

describe('the Library imports no mock or sample data', () => {
  const sources = import.meta.glob('../screens/{LibraryScreen.tsx,library/*.{ts,tsx}}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

  it('reads the whole Library screen and its parts', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(8)
  })

  it.each(Object.entries(sources))('%s does not import from data/ or the old library hook', (_name, code) => {
    expect(code).not.toMatch(/from\s+['"][./]*\/data\//)
    expect(code).not.toMatch(/hooks\/useLibrary['"]/)
  })
})
