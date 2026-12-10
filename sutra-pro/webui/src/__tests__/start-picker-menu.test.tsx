/** The Start heading's project menu (S02-PICKER): a Find box that filters as you type, a RECENT group (the last five picked, this browser's memory),
 *  the sidebar's own dot on every row, "All N projects" (Agent Org), "New project" (opens /new), and the keyboard. Every request is a read from an
 *  exact table; the one write a pick makes (PUT /api/teams/last) is in it and asserted. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { MENU_ROWS, menuRows } from '../screens/start/ProjectPicker'
import { RECENT_KEY } from '../lib/startPrefs'
import { installMemoryStorage } from '../test/memoryStorage'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'
import type { TeamRow } from '../api/orgTeams'

const where = { current: '' }
function Where(): null {
  const loc = useLocation()
  where.current = loc.pathname + loc.search
  return null
}

const dept = (id: string, name: string, node_status = 'idle') => ({ id, name, node_status })
const DEPTS = [dept('landing', 'Landing page'), dept('web-design', 'Web design', 'running'), dept('hiring', 'Hiring report', 'fault'), dept('audit', 'Audit trail')]

let net: Harness
/** What a picked team's own reads answer (the output pick, the budget chip and Decide for me each read its settings). */
const scoped = (depts: Array<{ id: string }>): Record<string, unknown> =>
  Object.fromEntries(depts.map((d) => [`GET /api/engine/settings?dept=${d.id}`, { output_types: [], effective: { output: 'auto', usd_budget: 20 }, next_run: { output: 'auto' } }]))
const mount = async (over: Record<string, unknown> = {}): Promise<void> => {
  const depts = (over['GET /api/departments'] ?? DEPTS) as Array<{ id: string }>
  // a team being made asks its quiet verdict (D621: GET /api/state?dept=, the one read every list's dot shares); one with something active has none
  const making = Object.fromEntries(['web-design', 'landing', 'hiring', 'audit'].map((id) => [`GET /api/state?dept=${id}&since=1000000000`, { status: 'running' }]))
  net = routeFetch(startReads({ 'GET /api/departments': DEPTS, 'PUT /api/teams/last': { dept: '' }, ...scoped(depts), ...making, ...over }))
  render(
    <MemoryRouter>
      <StartScreen />
      <Where />
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: /pick a project|landing page|web design|hiring report|audit trail/i })
}
const open = async (): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByRole('button', { name: /pick a project|landing page|web design|hiring report|audit trail/i }))
  return screen.getByRole('menu', { name: /where this goes/i })
}

let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => {
  storage = installMemoryStorage()
})
afterEach(() => {
  const stray = net?.unmatched() ?? []
  net?.restore()
  storage.restore()
  expect(stray).toEqual([])
})

const team = (id: string, name = id): TeamRow => ({ id, name, tone: 'idle', word: 'Not started yet', sessionId: null, purpose: '', functions: [] })

describe('menuRows (pure)', () => {
  const teams = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id) => team(id, `Project ${id}`))

  it('puts the recent ones first in the order given, drops one that no longer exists, and lists the others after, capped', () => {
    const rows = menuRows(teams, ['k', 'gone', 'c'], '')
    expect(rows.recent.map((t) => t.id)).toEqual(['k', 'c'])
    expect(rows.rest.map((t) => t.id)).toEqual(['a', 'b', 'd', 'e', 'f', 'g', 'h', 'i'])
    expect(rows.rest).toHaveLength(MENU_ROWS)
    expect(rows.more).toBe(2)
  })

  it('filters by name or id, any case, with no recent group', () => {
    expect(menuRows(teams, ['k'], 'PROJECT J').rest.map((t) => t.id)).toEqual(['j'])
    expect(menuRows(teams, ['k'], 'PROJECT J').recent).toEqual([])
    expect(menuRows([team('web-design', 'Pulse')], [], 'web').rest.map((t) => t.id)).toEqual(['web-design'])
    expect(menuRows(teams, [], 'nothing like it').rest).toEqual([])
  })
})

describe('the Start project menu (served screen)', () => {
  // mutation: delete the `.filter` in menuRows' typed branch (return every team) -> the list does not narrow and this goes red
  it('has a Find box that narrows the list as you type, and says so when nothing matches', async () => {
    await mount()
    const menu = await open()
    const box = within(menu).getByRole('searchbox', { name: 'Find a project' })
    expect(box).toHaveFocus()
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(4)
    fireEvent.change(box, { target: { value: 'hir' } })
    expect(within(menu).getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['Hiring report'])
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(within(menu).queryAllByRole('menuitemradio')).toEqual([])
    expect(within(menu).getByText('No project matches "zzz".')).toBeInTheDocument()
  })

  // mutation: make choosePick not call pushRecent/writeIds (StartScreen) -> the RECENT group never appears and this goes red
  it('keeps a RECENT group of the last picks, newest first, and remembers it in this browser', async () => {
    await mount()
    for (const name of ['Landing page', 'Audit trail', 'Hiring report']) {
      const menu = await open()
      fireEvent.click(within(menu).getByRole('menuitemradio', { name }))
      await waitFor(() => expect(screen.getByRole('button', { name })).toBeInTheDocument())
    }
    const menu = await open()
    const group = within(menu).getByRole('group', { name: 'Recent' })
    expect(within(group).getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['Hiring report', 'Audit trail', 'Landing page'])
    expect(JSON.parse(storage.store.getItem(RECENT_KEY) ?? '[]')).toEqual(['hiring', 'audit', 'landing'])
    expect(net.calls().filter((c) => c.method === 'PUT')).toEqual([
      { method: 'PUT', url: '/api/teams/last', body: { dept: 'landing' } },
      { method: 'PUT', url: '/api/teams/last', body: { dept: 'audit' } },
      { method: 'PUT', url: '/api/teams/last', body: { dept: 'hiring' } },
    ])
  })

  it('shows the sidebar dot on every row, and its words as the row description', async () => {
    await mount()
    const menu = await open()
    const rows = within(menu).getAllByRole('menuitemradio')
    expect(rows.map((r) => [r.textContent, r.getAttribute('aria-description')])).toEqual([
      ['Landing page', 'Not started yet'],
      ['Web design', 'Being made'],
      ['Hiring report', 'Something broke'],
      ['Audit trail', 'Not started yet'],
    ])
    // the dot is the one the sidebar draws: the shared StatusDot (idle / making / problem), so a picker row and a sidebar row for one team agree
    expect(rows.map((r) => r.querySelector('.dot')?.className)).toEqual(['dot idle', 'dot making', 'dot problem', 'dot idle'])
  })

  // mutation: delete the seeding `setRecent` in the last-pick effect of StartScreen -> a browser with no history shows no RECENT group and this goes red
  it('starts the recent list from the project last picked (kept on the server) when this browser has none', async () => {
    await mount({ 'GET /api/teams/last': { dept: 'audit' } })
    const menu = await open()
    expect(within(within(menu).getByRole('group', { name: 'Recent' })).getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['Audit trail'])
    expect(JSON.parse(storage.store.getItem(RECENT_KEY) ?? '[]')).toEqual(['audit'])
  })

  // mutation: remove the `rows.more > 0` link from Menu -> no "All N projects" and this goes red
  it('links "All N projects" to Agent Org once the list is longer than the menu', async () => {
    const many = Array.from({ length: 12 }, (_, i) => dept(`team-${i}`, `Team ${i}`))
    await mount({ 'GET /api/departments': many })
    const menu = await open()
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(MENU_ROWS)
    const all = within(menu).getByRole('menuitem', { name: 'All 12 projects' })
    expect(all.getAttribute('href')).toBe('/agent-org')
    fireEvent.click(all)
    await waitFor(() => expect(where.current).toBe('/agent-org'))
  })

  // mutation: make onNew clear the pick again (`choosePick('')`) instead of navigating -> the address stays "/" and this goes red
  it('"New project" opens the New project form', async () => {
    await mount()
    const menu = await open()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'New project' }))
    await waitFor(() => expect(where.current).toBe('/new'))
    expect(net.calls().filter((c) => c.method === 'PUT')).toEqual([]) // it picks nothing
  })

  // mutation: delete the Escape branch of Menu.onKeyDown -> the menu stays open and this goes red
  it('walks with the arrows, Enter takes the row in focus, Escape closes it and gives the focus back', async () => {
    await mount()
    const trigger = screen.getByRole('button', { name: /pick a project/i })
    const menu = await open()
    const box = within(menu).getByRole('searchbox', { name: 'Find a project' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    const rows = within(menu).getAllByRole('menuitemradio')
    expect(rows[0]).toHaveFocus()
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' })
    expect(rows[1]).toHaveFocus()
    fireEvent.keyDown(rows[1], { key: 'ArrowUp' })
    fireEvent.keyDown(rows[0], { key: 'ArrowUp' })
    expect(box).toHaveFocus()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: /where this goes/i })).toBeNull()
    expect(trigger).toHaveFocus()

    // Enter on a row is its click: the row is a button
    const again = await open()
    fireEvent.keyDown(within(again).getByRole('searchbox'), { key: 'ArrowDown' })
    const first = within(again).getAllByRole('menuitemradio')[0]
    fireEvent.click(first) // the browser turns Enter on a focused button into this click
    await waitFor(() => expect(screen.getByRole('button', { name: 'Landing page' })).toBeInTheDocument())
  })
})
