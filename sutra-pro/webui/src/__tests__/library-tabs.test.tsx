import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { DEPARTMENTS, SHARED_STATUS, libraryPage, templateRows } from '../test/fixtures/library'
import { back, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The Library has three tabs that live in the address: Templates, Skills, Artifacts (D876: no Rules tab; Catalog is the old name of Artifacts). Every URL is an exact match in the harness table. */

afterEach(teardownLibrary)

const T0 = 'GET /api/vault/library?kind=template&offset=0&limit=24'
const S0 = 'GET /api/vault/library?kind=skill&offset=0&limit=12'
const table = () => ({
  [T0]: libraryPage('template', templateRows(1, 3), 3, 0, 24),
  [S0]: libraryPage('skill', [], 0, 0, 12, { agent: 0 }),
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
})

describe('Library tabs', () => {
  it('lists exactly three tabs in order, Templates selected, one panel', async () => {
    await mountLibrary('/library', table())
    await screen.findByText('Template 1')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Templates', 'Skills', 'Artifacts'])
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(screen.getByRole('searchbox', { name: 'Search templates' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Search skills' })).toBeNull()
  })

  it('/library?tab=skills selects Skills and asks the skill URL', async () => {
    const { net } = await mountLibrary('/library?tab=skills', table())
    await screen.findByText('No skills yet.')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&offset=0&limit=12' }])
  })

  it('an unknown tab renders Templates and replaces the address', async () => {
    await mountLibrary('/library?tab=bogus', table())
    await screen.findByText('Template 1')
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(where()).toBe('/library?tab=templates'))
    // replaced, not pushed: Back must not land on the bad address again (a push would leave 'POP' then 'PUSH' here)
    expect(trail()).toEqual(['POP /library?tab=bogus', 'REPLACE /library?tab=templates'])
  })

  it('the old name ?tab=catalog opens Artifacts and the address is rewritten in place, with its team, search and page kept (D876)', async () => {
    const { net } = await mountLibrary('/library?tab=catalog&team=web&q=report', {
      ...table(),
      'GET /api/catalog?dept=web': { schema: 'library/1', artifacts: [] },
      'GET /api/shared-library?dept=web': SHARED_STATUS,
    })
    await waitFor(() => expect(where()).toBe('/library?tab=artifacts&team=web&q=report'))
    expect(screen.getByRole('tab', { name: 'Artifacts' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search artifacts' })).toHaveValue('report')
    expect(trail()).toEqual(['POP /library?tab=catalog&team=web&q=report', 'REPLACE /library?tab=artifacts&team=web&q=report'])
    expect(net.calls().map((c) => c.url)).toContain('/api/catalog?dept=web')
    expect(net.calls().map((c) => c.url).filter((u) => u.includes('kind=template'))).toEqual([]) // Artifacts from the first draw: Templates is never shown on the way
  })

  it('the Rules tab is gone: ?tab=rules is an unknown tab, so it opens Templates and asks for no rules (D876)', async () => {
    const { net } = await mountLibrary('/library?tab=rules&team=web', table())
    await screen.findByText('Template 1')
    expect(screen.queryByRole('tab', { name: 'Rules' })).toBeNull()
    await waitFor(() => expect(where()).toBe('/library?tab=templates&team=web'))
    expect(net.calls().map((c) => c.url).filter((u) => u.includes('/rules') || u.includes('/packs'))).toEqual([])
  })

  it('switching tabs is a push: Back returns to the tab it left', async () => {
    await mountLibrary('/library?tab=templates', table())
    await screen.findByText('Template 1')
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(trail()).toEqual(['POP /library?tab=templates', 'PUSH /library?tab=skills'])
    act(() => back())
    await screen.findByText('Template 1')
    expect(where()).toBe('/library?tab=templates')
  })

  it('switching to Skills clears the search, the origin and the page, and keeps the team', async () => {
    const { net } = await mountLibrary('/library?tab=templates&team=web&q=prd&origin=agent&size=12', {
      ...table(),
      'GET /api/vault/library?kind=template&origin=agent&q=prd&offset=0&limit=12': libraryPage('template', [], 0, 0, 12),
    })
    await screen.findByText(/No templates match/)
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills&team=web')
    expect(net.calls().map((c) => c.url)).toEqual([
      '/api/vault/library?kind=template&origin=agent&q=prd&offset=0&limit=12',
      '/api/vault/library?kind=skill&offset=0&limit=12',
    ])
  })

  it('arrow keys, Home and End move between the tabs and focus follows', async () => {
    await mountLibrary('/library', table())
    await screen.findByText('Template 1')
    const list = screen.getByRole('tablist', { name: 'Library sections' })
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    await screen.findByText('No skills yet.')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveFocus()
    fireEvent.keyDown(list, { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Artifacts' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Artifacts' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'Home' })
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
  })
})
