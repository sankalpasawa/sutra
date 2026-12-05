import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { DEPARTMENTS_FIXTURE, NEEDS_FIXTURE } from '../test/fixtures/orgTeams'
import { PACKS_FIXTURE, RULES_FIXTURE, catalogOf, skillPage, templatePage, templates } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The Library shell: four tabs on four addresses. Every request is asserted by its exact URL. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const T24 = 'GET /api/vault/library?kind=template&offset=0&limit=24'
const S12 = 'GET /api/vault/library?kind=skill&offset=0&limit=12'

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = `${l.pathname}${l.search}`
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <LibraryScreen />
      <Where />
    </MemoryRouter>,
  )

const TABLE = {
  [T24]: templatePage(templates(1, 24), 90, 0, 24),
  [S12]: skillPage([], 0),
  'GET /api/departments': DEPARTMENTS_FIXTURE,
  'GET /api/needs-you': NEEDS_FIXTURE,
  'GET /api/departments/growth/rules': { ...RULES_FIXTURE, dept_id: 'growth' },
  'GET /api/packs': PACKS_FIXTURE,
  'GET /api/catalog?dept=growth': catalogOf([]),
}

describe('the tabs', () => {
  it('are four, in order: Templates, Skills, Catalog, Rules; Templates is selected by default', async () => {
    h = routeFetch(TABLE)
    renderAt('/library')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Templates', 'Skills', 'Catalog', 'Rules'])
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    await screen.findByText('Template 1')
  })

  it('/library?tab=skills selects Skills and asks for skills, not templates', async () => {
    h = routeFetch(TABLE)
    renderAt('/library?tab=skills')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    await screen.findByText('No skills yet.')
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&offset=0&limit=12' }])
  })

  it('an unknown tab shows Templates and replaces the address (Back does not return to it)', async () => {
    h = routeFetch(TABLE)
    renderAt('/library?tab=bogus')
    await screen.findByText('Template 1')
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
    expect(where()).toBe('/library?tab=templates')
  })

  it('switching tabs clears the search, the origin, the page and the size, and asks the new tab for its own list', async () => {
    h = routeFetch({
      'GET /api/vault/library?kind=template&origin=agent&q=prd&offset=12&limit=12': templatePage(templates(13, 12, { origin: 'agent' }), 40, 12, 12),
      [S12]: skillPage([], 0),
    })
    renderAt('/library?tab=templates&q=prd&origin=agent&page=2&size=12')
    await screen.findByText('Template 13')
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills')
    expect(h.calls().map((c) => c.url)).toEqual([
      '/api/vault/library?kind=template&origin=agent&q=prd&offset=12&limit=12',
      '/api/vault/library?kind=skill&offset=0&limit=12',
    ])
    expect(screen.getByRole('searchbox', { name: 'Search skills' })).toHaveValue('')
  })

  it('the arrow keys, Home and End move between the tabs and focus the new one', async () => {
    h = routeFetch(TABLE)
    renderAt('/library')
    await screen.findByText('Template 1')
    const tablist = screen.getByRole('tablist', { name: 'Library sections' })
    screen.getByRole('tab', { name: 'Templates' }).focus()
    fireEvent.keyDown(tablist, { key: 'ArrowRight' })
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveFocus()
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(tablist, { key: 'End' })
    await waitFor(() => expect(where()).toBe('/library?tab=rules'))
    fireEvent.keyDown(tablist, { key: 'Home' })
    await waitFor(() => expect(where()).toBe('/library?tab=templates'))
    fireEvent.keyDown(tablist, { key: 'ArrowLeft' })
    await waitFor(() => expect(where()).toBe('/library?tab=rules'))
  })
})
