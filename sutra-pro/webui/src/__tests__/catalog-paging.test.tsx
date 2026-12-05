import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { CatalogView, matchesArtifact } from '../screens/library/CatalogView'
import { LibraryScreen } from '../screens/LibraryScreen'
import { DEPARTMENTS_FIXTURE, NEEDS_FIXTURE } from '../test/fixtures/orgTeams'
import { artifactWire, catalogOf } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { mapCatalog } from '../api/catalog'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The Catalog's rail of finished work: filtered by the tab's search, 12 to a page on the shared pager, client side (one read of the catalog). */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const SHARED = { schema: 'shared-library-status/1', connected: false, items: [], counts: { taken: 0, shared: 0, refused: 0 } }
const thirty = () => catalogOf(Array.from({ length: 30 }, (_, i) => artifactWire(i + 1)))
const table = (catalog: object = thirty()) => ({ 'GET /api/catalog?dept=web': catalog, 'GET /api/shared-library?dept=web': SHARED })

const rail = (): HTMLElement => screen.getByRole('complementary', { name: 'Finished work' })
const titles = (): string[] => Array.from(rail().querySelectorAll('.cat-card-title')).map((n) => n.textContent ?? '')
const renderCatalog = (query = '') =>
  render(
    <MemoryRouter>
      <CatalogView dept="web" query={query} />
    </MemoryRouter>,
  )

describe('Catalog paging', () => {
  it('30 artifacts are 12 to a page: 1–12 of 30, then 13–24, then page 3 holds the last 6', async () => {
    h = routeFetch(table())
    renderCatalog()
    await screen.findByText('Landing page 1')
    expect(screen.getByText('1–12 of 30')).toBeInTheDocument()
    expect(titles()).toHaveLength(12)
    expect(titles()[0]).toBe('Landing page 1')
    expect(titles()[11]).toBe('Landing page 12')

    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByText('25–30 of 30')).toBeInTheDocument()
    expect(titles()).toHaveLength(6)
    expect(titles()[0]).toBe('Landing page 25')
    expect(titles()[5]).toBe('Landing page 30')
  })

  it('reads the catalog once at its exact URL; paging and searching make no more requests', async () => {
    h = routeFetch(table())
    const view = renderCatalog()
    await screen.findByText('Landing page 1')
    const before = h.calls().filter((c) => c.url.startsWith('/api/catalog'))
    expect(before).toEqual([{ method: 'GET', url: '/api/catalog?dept=web' }])
    const total = h.calls().length
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    view.rerender(
      <MemoryRouter>
        <CatalogView dept="web" query="j2-run7" />
      </MemoryRouter>,
    )
    expect(titles()).toEqual(['Landing page 7'])
    expect(h.calls()).toHaveLength(total)
  })

  it('a search that matches a page-and-a-half starts again at page 1', async () => {
    h = routeFetch(table())
    const view = renderCatalog()
    await screen.findByText('Landing page 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByText('25–30 of 30')).toBeInTheDocument()
    view.rerender(
      <MemoryRouter>
        <CatalogView dept="web" query="landing" />
      </MemoryRouter>,
    )
    expect(screen.getByText('1–12 of 30')).toBeInTheDocument()
    expect(titles()[0]).toBe('Landing page 1')
  })

  it('selecting an artifact on page 2 keeps its detail pane when the person pages on', async () => {
    h = routeFetch(table())
    renderCatalog()
    await screen.findByText('Landing page 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    fireEvent.click(within(rail()).getByRole('button', { name: /Landing page 14/ }))
    expect(screen.getByRole('heading', { name: 'Landing page 14' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByRole('heading', { name: 'Landing page 14' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Artifact' })).toBeInTheDocument()
  })

  it('one page of work shows no pager', async () => {
    h = routeFetch(table(catalogOf([artifactWire(1), artifactWire(2)])))
    renderCatalog()
    await screen.findByText('Landing page 1')
    expect(screen.queryByRole('navigation', { name: 'Finished work pages' })).toBeNull()
    expect(screen.queryByText(/ of 2$/)).toBeNull()
  })
})

describe('Catalog search and its states', () => {
  it('a search that matches nothing says what was searched; an empty catalog says nothing is finished yet', async () => {
    h = routeFetch(table())
    renderCatalog('zzz')
    await screen.findByText('No finished work matches “zzz”.')
    h.restore()
    h = routeFetch(table(catalogOf([])))
    renderCatalog()
    await screen.findByText('Nothing finished yet. Whole artifacts a run produces appear here.')
  })

  it('an empty team name says to pick one', () => {
    h = routeFetch({})
    render(
      <MemoryRouter>
        <CatalogView dept="" />
      </MemoryRouter>,
    )
    expect(screen.getByText('Pick a team to see its finished work.')).toBeInTheDocument()
    expect(h.calls()).toEqual([])
  })

  const a = mapCatalog(
    catalogOf([artifactWire(1, { label: 'Pricing page', business: 'Acme Coffee', type: 'landing-page', run: 'j2-abc', date: '2026-11-03', status: 'done_with_open_items' })]),
  ).artifacts[0]
  it.each([
    ['label', 'pricing'],
    ['business', 'coffee'],
    ['type', 'landing-page'],
    ['run', 'j2-abc'],
    ['date', '2026-11-03'],
    ['status', 'open_items'],
  ])('matches on the %s, whatever the case', (_field, word) => {
    expect(matchesArtifact(a, word.toUpperCase())).toBe(true)
  })
  it('needs every word to match, and a blank search matches all', () => {
    expect(matchesArtifact(a, 'pricing coffee')).toBe(true)
    expect(matchesArtifact(a, 'pricing tea')).toBe(false)
    expect(matchesArtifact(a, '   ')).toBe(true)
  })
})

describe('Catalog address', () => {
  function Where(): null {
    ;(globalThis as { __where?: string }).__where = `${useLocation().pathname}${useLocation().search}`
    return null
  }
  it('the deep link /library?team=web-design&tab=catalog reads that team’s catalog', async () => {
    h = routeFetch({
      'GET /api/catalog?dept=web-design': thirty(),
      'GET /api/shared-library?dept=web-design': SHARED,
      'GET /api/departments': DEPARTMENTS_FIXTURE,
      'GET /api/needs-you': NEEDS_FIXTURE,
    })
    render(
      <MemoryRouter initialEntries={['/library?team=web-design&tab=catalog']}>
        <LibraryScreen />
        <Where />
      </MemoryRouter>,
    )
    await screen.findByText('Landing page 1')
    expect(h.calls().filter((c) => c.url.includes('catalog')).map((c) => c.url)).toEqual(['/api/catalog?dept=web-design'])
    expect(screen.getByRole('combobox', { name: 'Pick a team' })).toHaveValue('web-design')
  })

  it('searching in the Catalog tab filters the rail from the address and asks no new request', async () => {
    h = routeFetch({
      'GET /api/catalog?dept=growth': thirty(),
      'GET /api/shared-library?dept=growth': SHARED,
      'GET /api/departments': DEPARTMENTS_FIXTURE,
      'GET /api/needs-you': NEEDS_FIXTURE,
    })
    render(
      <MemoryRouter initialEntries={['/library?tab=catalog']}>
        <LibraryScreen />
        <Where />
      </MemoryRouter>,
    )
    await screen.findByText('Landing page 1')
    const asked = h.calls().length
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search catalog' }), { target: { value: 'j2-run21' } })
    await vi.waitFor(() => expect(titles()).toEqual(['Landing page 21']), { timeout: 3000 })
    expect((globalThis as { __where?: string }).__where).toBe('/library?tab=catalog&q=j2-run21')
    expect(h.calls()).toHaveLength(asked)
  })
})
