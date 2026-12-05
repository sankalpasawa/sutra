import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { DEPARTMENTS_FIXTURE, NEEDS_FIXTURE } from '../test/fixtures/orgTeams'
import { PACKS_FIXTURE, RULES_FIXTURE, skillPage, skillWire } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The Skills tab: a skill is listed only when the server says an agent made it. Today it lists none. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const S12 = 'GET /api/vault/library?kind=skill&offset=0&limit=12'

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = `${l.pathname}${l.search}`
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''

const renderAt = (url = '/library?tab=skills') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <LibraryScreen />
      <Where />
    </MemoryRouter>,
  )

describe('Skills tab: nothing is invented', () => {
  it('an empty answer shows the exact empty copy and no card', async () => {
    h = routeFetch({ [S12]: skillPage([], 0) })
    renderAt()
    await screen.findByText('No skills yet.')
    expect(screen.getByText('A skill appears here when an agent writes one. Nothing is shown that an agent did not make.')).toBeInTheDocument()
    expect(document.querySelector('.lib-card')).toBeNull()
    expect(screen.queryByText('Money movement')).toBeNull()
    expect(screen.queryByText('Product build')).toBeNull()
  })

  it('the shortcut to the practice packs opens the Rules tab', async () => {
    h = routeFetch({
      [S12]: skillPage([], 0),
      'GET /api/departments': DEPARTMENTS_FIXTURE,
      'GET /api/needs-you': NEEDS_FIXTURE,
      'GET /api/departments/growth/rules': { ...RULES_FIXTURE, dept_id: 'growth' },
      'GET /api/packs': PACKS_FIXTURE,
    })
    renderAt()
    await screen.findByText('No skills yet.')
    fireEvent.click(screen.getByRole('button', { name: 'Practice packs you can pick for a team are under Rules' }))
    await screen.findByText('Standing rules')
    expect(where()).toBe('/library?tab=rules')
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true')
  })

  it('a skill an agent did not make is not drawn even if the server sent it', async () => {
    h = routeFetch({ [S12]: skillPage([skillWire(1, 2, { origin: 'pack', title: 'Money movement' }), skillWire(2, 2)], 2) })
    renderAt()
    await screen.findByText('Skill 2')
    expect(screen.queryByText('Money movement')).toBeNull()
  })
})

describe('Skills tab: a skill an agent made', () => {
  it('shows 4 rules and "+10 more rules" for a skill of 14, in a tag column and a text column', async () => {
    h = routeFetch({ [S12]: skillPage([skillWire(1, 14)], 1) })
    renderAt()
    await screen.findByText('Skill 1')
    const card = document.querySelector('.lib-card') as HTMLElement
    const shown = card.querySelectorAll(':scope > .rules > .rule')
    expect(shown).toHaveLength(4)
    expect(Array.from(shown).map((r) => r.querySelector('.rule-tag')?.textContent)).toEqual(['Always', 'Ask', 'Never', 'Always'])
    expect(within(card).getByRole('button', { name: '+10 more rules' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(card).getByText('2 functions')).toBeInTheDocument()
    expect(within(card).getByText('Run j2-20261107-032237-632e')).toBeInTheDocument()
  })

  it('opens the rest of the rules under "+N more rules", and says when the server sent fewer than the skill holds', async () => {
    h = routeFetch({ [S12]: skillPage([skillWire(1, 14)], 1) })
    renderAt()
    await screen.findByText('Skill 1')
    expect(screen.queryByText(/Rule 5 of skill 1/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+10 more rules' }))
    expect(await screen.findByText(/Rule 5 of skill 1/)).toBeInTheDocument()
    expect(screen.getByText(/Rule 12 of skill 1/)).toBeInTheDocument()
    expect(screen.getByText('The skill holds 14 rules; the first 12 are listed here.')).toBeInTheDocument()
  })

  it('a skill of 4 rules or fewer has no "more" control', async () => {
    h = routeFetch({ [S12]: skillPage([skillWire(1, 4)], 1) })
    renderAt()
    await screen.findByText('Skill 1')
    expect(screen.queryByRole('button', { name: /more rule/ })).toBeNull()
  })
})

describe('Skills tab: the request', () => {
  it('searches and pages by the server: q and offset in the exact URL, 12 to a page', async () => {
    h = routeFetch({
      [S12]: skillPage([skillWire(1, 2)], 30, 0, 12),
      'GET /api/vault/library?kind=skill&q=audit&offset=0&limit=12': skillPage([skillWire(9, 2)], 30, 0, 12),
      'GET /api/vault/library?kind=skill&q=audit&offset=12&limit=12': skillPage([skillWire(13, 2)], 30, 12, 12),
    })
    renderAt()
    await screen.findByText('Skill 1')
    expect(screen.getByText('1–12 of 30')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), { target: { value: 'audit' } })
    await screen.findByText('Skill 9', undefined, { timeout: 3000 })
    expect(where()).toBe('/library?tab=skills&q=audit')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('Skill 13')
    expect(screen.getByText('13–24 of 30')).toBeInTheDocument()
    expect(h.calls().map((c) => c.url)).toEqual([
      '/api/vault/library?kind=skill&offset=0&limit=12',
      '/api/vault/library?kind=skill&q=audit&offset=0&limit=12',
      '/api/vault/library?kind=skill&q=audit&offset=12&limit=12',
    ])
  })

  it('a search with no answer names what was searched', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&q=zzz&offset=0&limit=12': skillPage([], 0) })
    renderAt('/library?tab=skills&q=zzz')
    await screen.findByText('No skills match “zzz”. Try a shorter word, or clear the search.')
  })

  it('a failed read says so and Try again asks the identical URL', async () => {
    const { errorEnvelope } = await import('../test/liveHarness')
    let n = 0
    h = routeFetch({ [S12]: () => (++n === 1 ? errorEnvelope(500, 'boom', 'down') : skillPage([], 0)) })
    renderAt()
    await screen.findByText('The library could not load right now.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('No skills yet.')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/vault/library?kind=skill&offset=0&limit=12', '/api/vault/library?kind=skill&offset=0&limit=12'])
  })
})
