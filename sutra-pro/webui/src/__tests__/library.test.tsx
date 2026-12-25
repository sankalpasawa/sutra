import { screen } from '@testing-library/react'
import libraryScreen from '../screens/LibraryScreen.tsx?raw'
import templatesTab from '../screens/library/TemplatesTab.tsx?raw'
import skillsTab from '../screens/library/SkillsTab.tsx?raw'
import libraryBits from '../screens/library/LibraryBits.tsx?raw'
import itemsHook from '../hooks/useLibraryItems.ts?raw'
import itemsApi from '../api/libraryItems.ts?raw'
import { DEPARTMENTS, libraryPage, templateRows } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary } from '../test/libraryKit'

afterEach(teardownLibrary)

describe('LibraryScreen', () => {
  it('renders the Library heading and its Templates tab from the served list, with the real card text', async () => {
    await mountLibrary('/library', { 'GET /api/vault/library?kind=template&offset=0&limit=24': libraryPage('template', templateRows(1, 2), 2, 0, 24) })
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('Template 2')).toBeInTheDocument()
    expect(screen.queryByText('Money movement')).toBeNull()
  })

  it('the deep link ?team=web-design&tab=artifacts asks that team\'s catalog', async () => {
    const { net } = await mountLibrary('/library?team=web-design&tab=artifacts', {
      'GET /api/departments': DEPARTMENTS,
      'GET /api/shared-library?dept=web-design': { connected: false, repo: '', counts: {}, items: [] },
      'GET /api/catalog?dept=web-design': { schema: 'library/1', artifacts: [] },
    })
    await screen.findByText('Nothing finished yet. Whole artifacts a run produces appear here.')
    expect(net.calls().map((c) => c.url)).toContain('/api/catalog?dept=web-design')
    expect(net.calls().filter((c) => c.url.startsWith('/api/catalog')).map((c) => c.url)).toEqual(['/api/catalog?dept=web-design'])
  })
})

describe('the Library reads nothing but the served library', () => {
  const sources = { libraryScreen, templatesTab, skillsTab, libraryBits, itemsHook, itemsApi }

  it('imports nothing from data/ (no mock), and no useLibrary', () => {
    for (const [name, code] of Object.entries(sources)) {
      expect(code, `${name} imports the mock data`).not.toMatch(/from ['"][./]*\/data\//)
      expect(code, `${name} uses the removed combined hook`).not.toMatch(/useLibrary\b|hooks\/useLibrary['"]/)
    }
  })

  it('the combined hook and the vault-tree reader are gone', () => {
    expect(Object.keys(import.meta.glob('../hooks/useLibrary.ts'))).toEqual([])
    expect(itemsApi).not.toMatch(/vault\/tree|vault\/doc/)
  })
})
