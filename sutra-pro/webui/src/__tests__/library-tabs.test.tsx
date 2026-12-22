import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { DEPARTMENTS, libraryPage } from '../test/fixtures/library'
import { back, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The Library has three tabs that live in the address: Skills, Catalog, Rules. Every URL is an exact match in the harness table. */

afterEach(teardownLibrary)

const S0 = 'GET /api/vault/library?kind=skill&offset=0&limit=12'
const table = () => ({
  [S0]: libraryPage('skill', [], 0, 0, 12, { agent: 0 }),
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
})

describe('Library tabs', () => {
  it('lists exactly three tabs in order, Skills selected, one panel', async () => {
    await mountLibrary('/library', table())
    await screen.findByText('No skills yet.')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Skills', 'Catalog', 'Rules'])
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(screen.getByRole('searchbox', { name: 'Search skills' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Search templates' })).toBeNull()
  })

  it('/library?tab=skills selects Skills and asks the skill URL', async () => {
    const { net } = await mountLibrary('/library?tab=skills', table())
    await screen.findByText('No skills yet.')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&offset=0&limit=12' }])
  })

  it('an unknown tab renders Skills and replaces the address', async () => {
    await mountLibrary('/library?tab=bogus', table())
    await screen.findByText('No skills yet.')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(where()).toBe('/library?tab=skills'))
    // replaced, not pushed: Back must not land on the bad address again (a push would leave 'POP' then 'PUSH' here)
    expect(trail()).toEqual(['POP /library?tab=bogus', 'REPLACE /library?tab=skills'])
  })

  it('the old Templates tab is no tab: its address renders Skills and is replaced', async () => {
    const { net } = await mountLibrary('/library?tab=templates', table())
    await screen.findByText('No skills yet.')
    await waitFor(() => expect(where()).toBe('/library?tab=skills'))
    expect(net.calls().map((c) => c.url)).toEqual(['/api/vault/library?kind=skill&offset=0&limit=12'])
  })

  it('switching tabs is a push: Back returns to the tab it left', async () => {
    await mountLibrary('/library?tab=skills', table())
    await screen.findByText('No skills yet.')
    fireEvent.click(screen.getByRole('tab', { name: 'Rules' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true'))
    expect(trail()).toEqual(['POP /library?tab=skills', 'PUSH /library?tab=rules'])
    act(() => back())
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills')
  })

  it('switching to Skills clears the search and the page size, and keeps the team', async () => {
    const { net } = await mountLibrary('/library?tab=rules&team=web&q=prd&size=24', table())
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true'))
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills&team=web')
    expect(net.calls().map((c) => c.url).filter((u) => u.startsWith('/api/vault/library'))).toEqual(['/api/vault/library?kind=skill&offset=0&limit=12'])
  })

  it('arrow keys, Home and End move between the tabs and focus follows', async () => {
    await mountLibrary('/library', table())
    await screen.findByText('No skills yet.')
    const list = screen.getByRole('tablist', { name: 'Library sections' })
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Catalog' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Catalog' })).toHaveFocus()
    fireEvent.keyDown(list, { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(list, { key: 'Home' })
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
  })
})
