/** The Find window (Ctrl K): one list, chosen with the arrows, opened with Enter, over the served app's own searches. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { FindDialog } from '../components/shell/FindDialog'
import { RECENT_KEY, writeIds } from '../lib/recent'
import { settingsNav } from '../components/shell/nav'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import type { TeamRow } from '../api/orgTeams'

const team = (id: string, name: string): TeamRow => ({ id, name, tone: 'idle', word: 'Not started yet', sessionId: null, purpose: '' })
const TEAMS = [team('p1', 'Landing page'), team('p2', 'Inbox agent')]
const BASE: RouteTable = { 'GET /api/limits': { spend: { limit: 50, spent: 12.4, level: 'none' }, guard: {} }, 'GET /api/sections': { version: 2, sections: [], archived_teams: [] }, 'GET /api/results': [] }
/** A finished run of the Shop that left these files. */
const left = (run: string, ...paths: string[]): object => ({ team: 'shop', team_name: 'Shop', task: `tsk_${run}`, run, status: 'done', ended_at: new Date().toISOString(), title: 'Rules', parts: [{ type: 'site', label: 'Website', file_count: paths.length, files: paths.map((path) => ({ path, bytes: 5 })) }], checks: {} })
const found = (q: string, over: RouteTable = {}): RouteTable => ({
  ...BASE,
  [`GET /api/find?q=${q}`]: {
    teams: [{ team_id: 'p1', team_name: 'Landing page', matched_on: ['name'] }, { team_id: 'shop', team_name: 'Shop', address: 'Shop', matched_on: ['purpose'], snippet: 'a page to sell on' }],
    messages: [{ session_id: 'cs_0123456789ab', message_id: 3, role: 'user', title: 'Shop chat', snippet: 'the page is ready', at: '2026-05-11T10:20:00', archived: false }],
    truncated: false,
  },
  [`GET /api/vault/search?q=${q}&offset=0&limit=6`]: {
    documents: [
      { path: 'shop/r1/page.md', label: 'Page plan', kind: 'artifact', filing: { department: 'Shop', run: 'First' } },
      { path: 'library/page-flow.md', label: 'Page flow', kind: 'template' },
    ],
    counts: { documents: 2 },
  },
  ...over,
})

let net: Harness
let closed: number
function Here(): JSX.Element {
  const l = useLocation()
  return <i data-testid="here">{`${l.pathname}${l.search}|${JSON.stringify(l.state)}`}</i>
}
function open(table: RouteTable = BASE): HTMLElement {
  closed = 0
  net = routeFetch(table)
  render(
    <MemoryRouter initialEntries={['/work']}>
      <FindDialog teams={TEAMS} waiting={2} onClose={() => (closed += 1)} />
      <Here />
    </MemoryRouter>,
  )
  return screen.getByRole('combobox', { name: 'Find anything' })
}
const type = (box: HTMLElement, value: string): void => void fireEvent.change(box, { target: { value } })
const chosen = (): string => screen.queryByRole('option', { selected: true })?.textContent ?? ''
const foot = (): string => screen.getByRole('status').textContent ?? ''
/** A server that answers when the test says so. */
function slow(q: string): { table: RouteTable; answer: () => void } {
  let answer = (): void => undefined
  const wait = new Promise<void>((resolve) => (answer = resolve))
  const table = found(q)
  return { table: { ...table, [`GET /api/find?q=${q}`]: async () => (await wait, table[`GET /api/find?q=${q}`]) }, answer }
}
const here = (): string => screen.getByTestId('here').textContent ?? ''
const lines = (name: string): string[] => within(screen.getByRole('group', { name })).getAllByRole('option').map((o) => o.querySelector('.k-ell')!.textContent ?? '')

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = net.unmatched()
  cleanup()
  net.restore()
  expect(stray).toEqual([])
})

describe('before a word is typed', () => {
  it('offers the projects opened lately, the places and a new project, with the box ready to type in', async () => {
    writeIds(RECENT_KEY, ['p2'])
    const box = open()
    expect(box).toHaveFocus()
    expect(lines('Opened lately')).toEqual(['Inbox agent'])
    expect(screen.getByRole('option', { name: /Attention/ })).toHaveTextContent('2 things need you')
    expect(await screen.findByText('$12.40 of $50 this month')).toBeInTheDocument()
    expect(lines('Do')).toEqual(['New project'])
  })
  it('offers all projects when none was opened yet', () => {
    open()
    expect(lines('Projects')).toEqual(['Landing page', 'Inbox agent'])
  })
})

describe('the files of finished work', () => {
  it('are found by their names, of the newest run once, and open on Files of their project', async () => {
    const none = { 'GET /api/find?q=refund': { teams: [], messages: [], truncated: false }, 'GET /api/vault/search?q=refund&offset=0&limit=6': { documents: [{ path: 'departments/shop/runs/r2/product/refund.md', label: 'Refund rules', kind: 'artifact', filing: { department: 'Shop' } }], counts: { documents: 1 } } }
    const box = open({ ...BASE, ...none, 'GET /api/results': [left('r2', 'product/refund-rules.ts', 'product/refund.md', 'refund/other.ts'), left('r1', 'product/refund-rules.ts')] })
    type(box, 'refund')
    await waitFor(() => expect(lines('Notes and files')).toEqual(['Refund rules', 'refund-rules.ts']))
    expect(foot()).toBe('2 found')
    const row = within(screen.getByRole('group', { name: 'Notes and files' })).getAllByRole('option')[1]
    expect(row).toHaveTextContent('Shop, work of today')
    fireEvent.click(row)
    expect(here()).toContain('/team/shop?file=product%2Frefund-rules.ts&run=r2&tab=files')
  })
  it('that are too many are cut, and the foot says that there is more', async () => {
    const none = { 'GET /api/find?q=item': { teams: [], messages: [], truncated: false }, 'GET /api/vault/search?q=item&offset=0&limit=6': { documents: [], counts: { documents: 0 } } }
    type(open({ ...BASE, ...none, 'GET /api/results': [left('r1', ...Array.from({ length: 9 }, (_, i) => `item-${i}.ts`))] }), 'item')
    await waitFor(() => expect(foot()).toBe('6 found, and more: add a word'))
  })
  it('that cannot be read are named, and the next words ask for them again', async () => {
    const none = { 'GET /api/find?q=zebr': { teams: [], messages: [] }, 'GET /api/vault/search?q=zebr&offset=0&limit=6': { documents: [] }, 'GET /api/find?q=zebra': { teams: [], messages: [] }, 'GET /api/vault/search?q=zebra&offset=0&limit=6': { documents: [] } }
    let asked = 0
    const box = open({ ...BASE, ...none, 'GET /api/results': () => (asked++ ? [left('r1', 'zebra.ts')] : errorEnvelope(500, 'internal', 'x')) })
    type(box, 'zebr')
    await waitFor(() => expect(foot()).toBe('Nothing found. It could not look in notes and files.'))
    type(box, 'zebra')
    await waitFor(() => expect(lines('Notes and files')).toEqual(['zebra.ts']))
  })
})

describe('a search', () => {
  it('stands in one list: projects (yours first, none twice), workflows, notes and files, chats, pages, and a new project', async () => {
    type(open(found('page')), 'page')
    expect(lines('Projects')).toEqual(['Landing page']) // yours, before the server has answered
    await screen.findByRole('group', { name: 'In chats' })
    expect(lines('Projects')).toEqual(['Landing page', 'Shop'])
    expect(lines('Workflows')).toEqual(['Page flow'])
    expect(lines('Notes and files')).toEqual(['Page plan'])
    expect(lines('In chats')).toEqual(['“the page is ready”'])
    expect(lines('Do')).toEqual(['Start a new project with “page”'])
    expect(foot()).toBe('5 found')
    expect(screen.getByRole('option', { name: /the page is ready/ })).toHaveTextContent('you, Shop chat')
  })

  it('says that it looks from the first letter on, never that it found nothing before it has looked', async () => {
    const s = slow('zebra')
    type(open(s.table), 'zebra')
    expect(foot()).toBe('Looking…')
    await waitFor(() => expect(net.calls().map((c) => c.url)).toContain('/api/find?q=zebra'))
    expect(foot()).toBe('Looking…')
    s.answer()
    await waitFor(() => expect(foot()).toBe('5 found'))
  })

  it('keeps the row that was chosen when others come in above it', async () => {
    const s = slow('usage'), box = open(s.table)
    type(box, 'usage')
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    expect(chosen()).toContain('Start a new project')
    s.answer()
    await screen.findByRole('group', { name: 'In chats' })
    expect(chosen()).toContain('Start a new project')
  })

  it('an Enter before the answer waits for it, and opens what was found', async () => {
    const s = slow('zebra'), box = open(s.table)
    type(box, 'zebra')
    expect(chosen()).toBe('') // nothing is sure to be the first one yet
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(closed).toBe(0)
    s.answer()
    await waitFor(() => expect(here()).toBe('/team/p1|null'))
  })

  it('an Enter before the answer starts no project when nothing was found; the next Enter does', async () => {
    const box = open({ ...BASE, 'GET /api/find?q=zebra': { teams: [], messages: [] }, 'GET /api/vault/search?q=zebra&offset=0&limit=6': { documents: [] } })
    type(box, 'zebra')
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(foot()).toBe('Nothing found'))
    expect(closed).toBe(0)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(here()).toBe('/|{"say":"zebra"}')
  })

  it('a project of that name opens at once: nothing can come above it', () => {
    const box = open(slow('landing').table)
    type(box, 'landing')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(here()).toBe('/team/p1|null')
  })

  it('what was found for the words before is dim and cannot be chosen', async () => {
    const s = slow('zebra'), box = open({ ...found('page'), ...s.table })
    type(box, 'page')
    await screen.findByRole('group', { name: 'In chats' })
    type(box, 'zebra')
    const old = screen.getByRole('option', { name: /Page flow/ })
    expect(old).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(old)
    fireEvent.pointerMove(old)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect([closed, chosen()]).toEqual([0, ''])
    type(box, 'zebr') // the Enter was for the words before
    s.answer()
  })

  it('is walked with the arrows, round the end, and Enter opens the chosen line', async () => {
    const box = open(found('page'))
    type(box, 'page')
    await screen.findByRole('group', { name: 'In chats' })
    expect(chosen()).toContain('Landing page')
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    expect(chosen()).toContain('Start a new project')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(chosen()).toContain('Shop')
    expect(box).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { selected: true }).id)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(here()).toBe('/team/shop|null')
    expect(closed).toBe(1)
  })

  it('opens a chat at the message that was found', async () => {
    type(open(found('page')), 'page')
    fireEvent.click(await screen.findByRole('option', { name: /the page is ready/ }))
    expect(here()).toBe('/chat/cs_0123456789ab?m=3|null')
  })

  it('takes the words along to Start', async () => {
    const box = open(found('page%20one'))
    type(box, 'page one')
    fireEvent.click(await screen.findByRole('option', { name: /Start a new project/ }))
    expect(here()).toBe('/|{"say":"page one"}')
    await waitFor(() => expect(closed).toBe(1))
  })

  it('finds a page of the settings by another word for it, and each line of it by its own', () => {
    const box = open(found('budget'))
    type(box, 'budget')
    expect(lines('Go to')).toEqual(['Usage and limits', 'Budget of a run'])
    type(box, 'quiet hours')
    expect(lines('Go to')).toEqual(['Notices'])
    type(box, 'safe copy')
    expect(lines('Go to')).toEqual(['Keep a safe copy'])
    expect(screen.getByRole('option', { name: /Keep a safe copy/ })).toHaveTextContent('Settings, About')
  })

  it('walks every part of a project that was found, each a line of its own', async () => {
    const part = (node: string, address: string): Record<string, unknown> => ({ team_id: 'shop', team_name: 'Shop', node_id: node, address, matched_on: ['purpose'] })
    const box = open({ ...found('sell'), 'GET /api/find?q=sell': { teams: [part('shop', 'Shop'), part('shop.menu', 'Shop › Menu'), part('shop.prices', 'Shop › Prices')], messages: [] } })
    type(box, 'sell')
    await waitFor(() => expect(lines('Projects')).toEqual(['Shop', 'Shop › Menu', 'Shop › Prices']))
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(chosen()).toContain('Shop › Menu')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(chosen()).toContain('Shop › Prices')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(chosen()).toContain('Page flow')
  })

  it('says of a note where it is and when it was written', async () => {
    type(open({ ...found('page'), 'GET /api/vault/search?q=page&offset=0&limit=6': { documents: [{ path: 'shop/r1/page.md', label: 'Page plan', kind: 'artifact', filing: { department: 'Shop', run: 'First' }, mtime: Date.now() / 1000 }, { path: 'notes/page.md', label: 'Page words', kind: 'note', mtime: null }], counts: { documents: 2 } } }), 'page')
    expect(await screen.findByRole('option', { name: /Page plan/ })).toHaveTextContent('Page planShop, today')
    expect(screen.getByRole('option', { name: /Page words/ })).toHaveTextContent('Page wordsVault, the whole company')
  })

  it('does not say that nothing was found when it could look nowhere', async () => {
    type(open({ ...BASE, 'GET /api/find?q=zebra': errorEnvelope(500, 'internal', 'x'), 'GET /api/vault/search?q=zebra&offset=0&limit=6': errorEnvelope(500, 'internal', 'x') }), 'zebra')
    await waitFor(() => expect(foot()).toBe('It could not look in the company and its chats, nor in notes and files.'))
  })

  it('says where it could not look, and still shows the rest', async () => {
    type(open(found('page', { 'GET /api/find?q=page': () => errorEnvelope(500, 'internal', 'down') })), 'page')
    await waitFor(() => expect(foot()).toBe('3 found. It could not look in the company and its chats.'))
    expect(lines('Projects')).toEqual(['Landing page'])
  })

  it('says of a project that it is in the archive', async () => {
    type(open(found('landing', { 'GET /api/sections': { version: 2, sections: [], archived_teams: ['p1'] } })), 'landing')
    await waitFor(() => expect(screen.getByRole('option', { name: /Landing page/ })).toHaveTextContent('in the archive'))
  })
})

it('Escape closes it', () => {
  fireEvent.keyDown(open(), { key: 'Escape' })
  expect(closed).toBe(1)
})

// one test for each page: together they need more than the time of one test when the computer is busy
it.each(settingsNav.flatMap((g) => g.pages).filter((p) => p.lines))('every line of Settings it knows stands on the page it leads to: $label', async (p) => {
  net = routeFetch({})
  const missing: string[] = []
  await openSettings(settingsRoutes(), p.to)
  // as words, or as the name of a choice
  for (const line of p.lines!) await waitFor(() => expect(screen.queryAllByText(line).length + screen.queryAllByLabelText(line).length).toBeGreaterThan(0)).catch(() => missing.push(line))
  closeSettings()
  expect(missing).toEqual([])
})
