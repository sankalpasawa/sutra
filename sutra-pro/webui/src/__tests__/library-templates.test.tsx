import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryPage, templateRows, wireTemplate, wireTemplateDetail } from '../test/fixtures/library'
import { back, listed, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** The shelf of templates: a page of ten from the server, the search and the origin in the address, and only what a record holds in a row. */
afterEach(() => {
  vi.useRealTimers()
  teardownLibrary()
})

const T = (qs: string): string => `GET /api/vault/library?kind=template&${qs}`
const pageSays = (text: string): Promise<void> => waitFor(() => expect(screen.getByRole('navigation', { name: 'Templates pages' }).parentElement).toHaveTextContent(text))
const row = (name: string): HTMLElement => screen.getByRole('button', { name }).closest('[role="row"]') as HTMLElement

describe('the templates that come with Sutra', () => {
  it('have a name and a sentence for you, in the list and beside it, and open by the name of their record', async () => {
    await mountLibrary('/library', { [T('offset=0&limit=10')]: libraryPage('template', ['DESIGN', 'GOAL', 'WEBSITE'].map((n, i) => wireTemplate(i + 1, { title: `${n} generic template`, about: null })), 3, 0, 10) })
    expect(within((await screen.findByText('Look of a brand')).closest('[role="row"]') as HTMLElement).getByText('Colours, letters and spaces in one place')).toBeInTheDocument()
    expect(within(screen.getByText('Goal').closest('[role="row"]') as HTMLElement).getByText('What the work is for, the facts it rests on, and what was assumed')).toBeInTheDocument()
    expect(within(screen.getByText('Part of a page').closest('[role="row"]') as HTMLElement).getByText('What one part of a website says and looks like, and the facts behind it')).toBeInTheDocument()
    fireEvent.click(row('Part of a page'))
    expect(within(await screen.findByRole('complementary', { name: 'Template' })).getByText('Part of a page')).toBeInTheDocument()
    expect(where()).toContain('entry=WEBSITE+generic+template')
  })
})

describe('what it asks', () => {
  it('waits until you pause, asks once, and keeps one step of history for the whole search', async () => {
    const { net } = await mountLibrary('/library', { [T('q=prd&offset=0&limit=10')]: libraryPage('template', [wireTemplate(7, { title: 'PRD base' })], 1, 0, 10) })
    await screen.findByText('Template 1')
    vi.useFakeTimers()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a template' }), { target: { value: 'prd' } })
    act(() => void vi.advanceTimersByTime(299))
    expect(listed(net, 'template')).toHaveLength(1)
    act(() => void vi.advanceTimersByTime(1))
    vi.useRealTimers()
    await screen.findByText('PRD base')
    expect(trail()).toEqual(['POP /library', 'REPLACE /library?tab=templates&q=prd'])
    expect(listed(net, 'template')).toEqual(['offset=0&limit=10', 'q=prd&offset=0&limit=10'])
  })

  it('the choice of where they come from says how many of each, and is in the address', async () => {
    const counts = { base: 1, starter: 1, agent: 1, all: 3 }
    const { net } = await mountLibrary('/library', {
      [T('origin=base%2Cstarter&offset=0&limit=10')]: libraryPage('template', templateRows(1, 2), 2, 0, 10, counts),
      [T('origin=agent&offset=0&limit=10')]: libraryPage('template', [wireTemplate(5, { origin: 'agent', title: 'Mine' })], 1, 0, 10, counts),
    })
    await screen.findByText('Template 1')
    const group = screen.getByRole('radiogroup', { name: 'Which templates' })
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['All 3', 'Came with Sutra 2', 'Made by builders 1'])
    fireEvent.click(within(group).getByRole('radio', { name: /Made by builders/ }))
    await screen.findByText('Mine')
    expect(where()).toBe('/library?tab=templates&origin=agent')
    fireEvent.click(within(group).getByRole('radio', { name: /Came with Sutra/ }))
    await waitFor(() => expect(listed(net, 'template').at(-1)).toBe('origin=base%2Cstarter&offset=0&limit=10'))
  })

  it('turns pages in the address, and Back from a filter returns to the page you were on', async () => {
    const { net } = await mountLibrary('/library?tab=templates&page=2', {
      [T('offset=10&limit=10')]: libraryPage('template', templateRows(11, 10), 24, 10, 10, { all: 24 }),
      [T('offset=20&limit=10')]: libraryPage('template', templateRows(21, 4), 24, 20, 10, { all: 24 }),
      [T('origin=agent&offset=0&limit=10')]: libraryPage('template', [wireTemplate(5, { origin: 'agent', title: 'Mine' })], 1, 0, 10, { all: 24 }),
    })
    await screen.findByText('Template 11')
    await pageSays('11 to 20 of 24')
    fireEvent.click(screen.getByRole('button', { name: 'The next page' }))
    await screen.findByText('Template 21')
    await pageSays('21 to 24 of 24')
    expect(screen.getByRole('button', { name: 'The next page' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: /Made by builders/ }))
    await screen.findByText('Mine')
    act(() => back())
    await screen.findByText('Template 21')
    expect(where()).toBe('/library?tab=templates&page=3')
    expect(listed(net, 'template').at(-1)).toBe('offset=20&limit=10')
  })
})

describe('what a row says', () => {
  it('what it gives a builder, who made it, how its uses went, how often and when', async () => {
    await mountLibrary('/library', {
      [T('offset=0&limit=10')]: libraryPage('template', [
        wireTemplate(1, { title: 'Rules', about: 'Each rule with a test', origin: 'agent', used_runs: 3, checked: 3, passed: 2, last_used: '2020-05-03' }),
        wireTemplate(2, { title: 'Report' }),
        wireTemplate(3, { title: 'Older', used_runs: 2, last_used: '2020-05-01', about: null, origin: 'agent', made_in: 'Studio booking', made_by: { run: 'j2-x', workflow: 'W-3' } }),
      ], 3, 0, 10),
    })
    await screen.findByText('Rules')
    for (const words of ['Each rule with a test', 'made by a builder', '2 of 3', '3 May 2020']) expect(row('Rules')).toHaveTextContent(words)
    expect(row('Report').textContent).toBe('Reportcame with Sutranot used yet0never') // nobody wrote a line about it, and its row makes none up
    expect(row('Older')).toHaveTextContent('From Studio booking, W3')
    expect(row('Older')).toHaveTextContent('not recorded') // used, and nobody wrote down how it went
  })

  it('opens beside the list and stays on its page; a second press closes it', async () => {
    await mountLibrary('/library?tab=templates&page=2', {
      [T('offset=10&limit=10')]: libraryPage('template', [wireTemplate(11, { family: 'library/prd/specs/a', version: 4 })], 11, 10, 10),
      'GET /api/vault/template?entry=Template%2011%404&family=library%2Fprd%2Fspecs%2Fa': wireTemplateDetail({ name: 'Template 11' }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Template 11' }))
    await screen.findByRole('complementary', { name: 'Template' })
    expect(new URLSearchParams(where().split('?')[1]).get('page')).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: 'Template 11' }))
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull())
    expect(where()).toBe('/library?tab=templates&page=2')
  })
})

it('a search that finds nothing offers the whole shelf again', async () => {
  await mountLibrary('/library?tab=templates&q=zzz', { [T('q=zzz&offset=0&limit=10')]: libraryPage('template', [], 0, 0, 10) })
  await screen.findByText('No template matches “zzz”')
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
  await screen.findByText('Template 1')
  expect(where()).toBe('/library?tab=templates')
  expect(screen.getByRole('searchbox', { name: 'Find a template' })).toHaveValue('')
})

it('says how many templates of this computer it does not list, and why', async () => {
  const { unmount } = await mountLibrary('/library')
  expect(await screen.findByText('Not listed: 26 templates made by test runs.')).toBeInTheDocument()
  unmount()
  teardownLibrary()
  await mountLibrary('/library', { [T('offset=0&limit=10')]: libraryPage('template', templateRows(1, 1), 1, 0, 10, { hidden_mock: 0, unverified: 0 }) })
  await screen.findByText('Template 1')
  expect(screen.queryByText(/^Not listed/)).toBeNull()
})
