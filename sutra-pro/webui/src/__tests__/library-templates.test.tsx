import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { LibraryScreen } from '../screens/LibraryScreen'
import { errorEnvelope } from '../test/liveHarness'
import { COUNTS, templatePage, templateWire, templates } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The Templates tab: the library's templates, 24 to a page from the server, with the search, the origin choice and the pager in the address. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const LIB = '/api/vault/library?kind=template'

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = `${l.pathname}${l.search}`
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''

const renderAt = (url = '/library') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <LibraryScreen />
      <Where />
    </MemoryRouter>,
  )

const grid = (): HTMLElement => document.querySelector('.grid-tpl') as HTMLElement
const names = (): string[] => Array.from(grid().querySelectorAll('.cname')).map((n) => n.textContent ?? '')

describe('Templates tab: the request', () => {
  it('asks exactly the first page and never the vault tree or a document', async () => {
    h = routeFetch({ [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 24), 90, 0, 24) })
    renderAt()
    await screen.findByText('Template 1')
    expect(h.calls()).toEqual([{ method: 'GET', url: `${LIB}&offset=0&limit=24` }])
    expect(h.calls().some((c) => c.url.startsWith('/api/vault/tree') || c.url.startsWith('/api/vault/doc'))).toBe(false)
    expect(names()).toHaveLength(24)
    expect(screen.getByText('1–24 of 90')).toBeInTheDocument()
  })

  it('typing a word asks the server after 300 ms and puts it in the address', async () => {
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 24), 90, 0, 24),
      [`GET ${LIB}&q=prd&offset=0&limit=24`]: templatePage(templates(100, 3), 3, 0, 24),
    })
    renderAt()
    await screen.findByText('Template 1')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'prd' } })
    await new Promise((r) => setTimeout(r, 150))
    expect(h.calls()).toHaveLength(1) // nothing is sent while the person is still typing, nor 150 ms after the last key
    expect(where()).toBe('/library')
    await screen.findByText('Template 100', undefined, { timeout: 3000 })
    expect(h.calls().map((c) => c.url)).toEqual([`${LIB}&offset=0&limit=24`, `${LIB}&q=prd&offset=0&limit=24`])
    expect(where()).toBe('/library?tab=templates&q=prd')
    expect(screen.getByRole('searchbox', { name: 'Search templates' })).toHaveValue('prd')
  })

  it('Built-in asks for base and starter, Made by agents for agent, All for neither; the choice shows the library-wide counts', async () => {
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 24), 90, 0, 24, { agent: 2 }),
      [`GET ${LIB}&origin=base%2Cstarter&offset=0&limit=24`]: templatePage(templates(200, 2), 90, 0, 24, { agent: 2 }),
      [`GET ${LIB}&origin=agent&offset=0&limit=24`]: templatePage(templates(300, 2, { origin: 'agent' }), 2, 0, 24, { agent: 2 }),
    })
    renderAt()
    await screen.findByText('Template 1')
    const group = screen.getByRole('radiogroup', { name: 'Which templates' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['All (92)', 'Built-in (90)', 'Made by agents (2)'])

    fireEvent.click(within(group).getByRole('radio', { name: 'Built-in (90)' }))
    await screen.findByText('Template 200')
    expect(where()).toBe('/library?tab=templates&origin=builtin')
    fireEvent.click(within(group).getByRole('radio', { name: 'Made by agents (2)' }))
    await screen.findByText('Template 300')
    expect(where()).toBe('/library?tab=templates&origin=agent')
    expect(h.calls().map((c) => c.url)).toEqual([
      `${LIB}&offset=0&limit=24`,
      `${LIB}&origin=base%2Cstarter&offset=0&limit=24`,
      `${LIB}&origin=agent&offset=0&limit=24`,
    ])
    expect(within(group).getByRole('radio', { name: 'Made by agents (2)' })).toHaveAttribute('aria-checked', 'true')
  })

  it('page 2 asks offset 24 and says 25–48 of 90; the page is in the address', async () => {
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 24), 90, 0, 24),
      [`GET ${LIB}&offset=24&limit=24`]: templatePage(templates(25, 24), 90, 24, 24),
    })
    renderAt()
    await screen.findByText('Template 1')
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('Template 25')
    expect(screen.getByText('25–48 of 90')).toBeInTheDocument()
    expect(where()).toBe('/library?page=2')
    expect(h.calls().map((c) => c.url)).toEqual([`${LIB}&offset=0&limit=24`, `${LIB}&offset=24&limit=24`])
  })

  it('a deep link to page 3 asks offset 48 straight away', async () => {
    h = routeFetch({ [`GET ${LIB}&offset=48&limit=24`]: templatePage(templates(49, 24), 90, 48, 24) })
    renderAt('/library?tab=templates&page=3')
    await screen.findByText('Template 49')
    expect(screen.getByText('49–72 of 90')).toBeInTheDocument()
  })
})

describe('Templates tab: what a card says', () => {
  it('shows the origin badge of each origin and "Run <id>" only for what an agent made', async () => {
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: templatePage(
        [templateWire(1, { origin: 'base', title: 'PRD base' }), templateWire(2, { origin: 'starter' }), templateWire(3, { origin: 'agent' })],
        3,
        0,
        24,
        { agent: 1 },
      ),
    })
    renderAt()
    await screen.findByText('PRD base')
    const cards = Array.from(grid().querySelectorAll('.lib-card')) as HTMLElement[]
    expect(cards.map((c) => c.querySelector('.origin-badge')?.textContent)).toEqual(['Built-in', 'Built-in example', 'Made by an agent'])
    expect(cards.map((c) => c.querySelector('.by')?.textContent ?? null)).toEqual([null, null, 'Run j2-20261107-032203-632e'])
    expect(cards[2].querySelector('.by')).toHaveAttribute('title', 'Run j2-20261107-032203-632e · workflow plan · 2026-11-07')
    expect(within(cards[0]).getByText('v1')).toBeInTheDocument()
    expect(within(cards[0]).getByText('The base every Website product requirements template extends')).toBeInTheDocument()
  })

  it('says how many templates it hides, from the counts: 26 made by test runs, none unproven', async () => {
    h = routeFetch({ [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 2), 2, 0, 24, { hidden_mock: 26, unverified: 0 }) })
    renderAt()
    await screen.findByText('26 templates made by test runs are not shown.')
    expect(screen.queryByText(/no recorded maker/)).toBeNull()
  })

  it('says it for templates with no recorded maker too', async () => {
    h = routeFetch({ [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 2), 2, 0, 24, { hidden_mock: 0, unverified: 3 }) })
    renderAt()
    await screen.findByText('3 templates with no recorded maker are not shown.')
    expect(screen.queryByText(/test runs/)).toBeNull()
  })

  it('keeps "How the library works" closed until it is opened', async () => {
    h = routeFetch({ [`GET ${LIB}&offset=0&limit=24`]: templatePage(templates(1, 2), 2, 0, 24) })
    renderAt()
    await screen.findByText('Template 1')
    const head = screen.getByRole('button', { name: 'How the library works' })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Reuse\./)).toBeNull()
    fireEvent.click(head)
    expect(await screen.findByText(/Reuse\./)).toBeInTheDocument()
  })
})

describe('Templates tab: the states', () => {
  it('an empty library says so, and a search that finds nothing says what was searched', async () => {
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: templatePage([], 0, 0, 24, { ...COUNTS, base: 0, starter: 0, hidden_mock: 0 }),
      [`GET ${LIB}&q=zzz&offset=0&limit=24`]: templatePage([], 0, 0, 24),
    })
    renderAt()
    await screen.findByText('No templates yet. Built-in templates ship with Sutra; the ones your agents make appear here.')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'zzz' } })
    await screen.findByText('No templates match “zzz”. Try a shorter word, or clear the search.', undefined, { timeout: 3000 })
  })

  it('a failed read says so and Try again asks the IDENTICAL URL again', async () => {
    let n = 0
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: () => (++n === 1 ? errorEnvelope(500, 'boom', 'down') : templatePage(templates(1, 2), 2, 0, 24)),
    })
    renderAt()
    await screen.findByText('The library could not load right now.')
    expect(screen.queryByText('Template 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Template 1')
    expect(h.calls().map((c) => c.url)).toEqual([`${LIB}&offset=0&limit=24`, `${LIB}&offset=0&limit=24`])
  })

  it('a slow answer to an old search never replaces the newer one', async () => {
    let release: (() => void) | undefined
    h = routeFetch({
      [`GET ${LIB}&offset=0&limit=24`]: () => new Promise((resolve) => (release = () => resolve(templatePage(templates(1, 2), 2, 0, 24)))),
      [`GET ${LIB}&q=new&offset=0&limit=24`]: templatePage(templates(500, 1), 1, 0, 24),
    })
    renderAt()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'new' } })
    await screen.findByText('Template 500', undefined, { timeout: 3000 })
    await waitFor(() => expect(release).toBeDefined())
    release?.()
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText('Template 1')).toBeNull()
    expect(screen.getByText('Template 500')).toBeInTheDocument()
  })
})
