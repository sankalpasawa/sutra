/** The Find window (Ctrl K): one list, chosen with the arrows, opened with Enter, over the served app's own searches. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { FindDialog } from '../components/shell/FindDialog'
import { RECENT_KEY, writeIds } from '../lib/recent'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import type { TeamRow } from '../api/orgTeams'

const team = (id: string, name: string): TeamRow => ({ id, name, tone: 'idle', word: 'Not started yet', sessionId: null, purpose: '', functions: [] })
const TEAMS = [team('p1', 'Landing page'), team('p2', 'Inbox agent')]
const LIMITS = { spend: { limit: 50, spent: 12.4, level: 'none' }, guard: {} }
const found = (q: string, over: RouteTable = {}): RouteTable => ({
  'GET /api/limits': LIMITS,
  [`GET /api/find?q=${q}`]: {
    teams: [{ team_id: 'p1', team_name: 'Landing page', matched_on: ['name'] }, { team_id: 'shop', team_name: 'Shop', address: 'Shop', matched_on: ['purpose'], snippet: 'a page to sell on' }],
    messages: [{ session_id: 'cs_0123456789ab', message_id: 3, title: 'Shop chat', snippet: 'the page is ready', at: '2026-05-11T10:20:00', archived: false }],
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
function open(table: RouteTable = { 'GET /api/limits': LIMITS }): HTMLElement {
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
const chosen = (): string => screen.getByRole('option', { selected: true }).textContent ?? ''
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
    expect(screen.getByRole('status')).toHaveTextContent('5 found')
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

  it('finds a page of the settings by another word for it', () => {
    type(open(found('budget')), 'budget')
    expect(lines('Go to')).toEqual(['Usage and limits'])
  })

  it('says so when the search is down, and still shows your own projects', async () => {
    type(open(found('page', { 'GET /api/find?q=page': () => errorEnvelope(500, 'internal', 'down') })), 'page')
    expect(await screen.findByText('Search across your org is not available right now.')).toBeInTheDocument()
    expect(lines('Projects')).toEqual(['Landing page'])
  })
})

it('Escape closes it', () => {
  fireEvent.keyDown(open(), { key: 'Escape' })
  expect(closed).toBe(1)
})
