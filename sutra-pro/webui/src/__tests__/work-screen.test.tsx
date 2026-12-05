/** The Work screen as served: rows, filters, tag editing, "How did it go?" and the states of the list. The app talks to the live harness
 *  (src/test/liveHarness.ts) by EXACT method + URL; a URL it does not know fails the test. The sample rows are gone: every row below
 *  comes from the harness as the server would send it (src/test/fixtures/work.ts). */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { WorkScreenView } from '../screens/WorkScreen'
import type { WorkView } from '../hooks/useWork'
import type { PagedList } from '../hooks/usePagedList'
import { SIX, SUMMARY, TAGS } from '../test/fixtures/work'
import { closeWork, openWork } from '../test/openWork'
import { jsonResponse } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'

afterEach(closeWork)

/** The server over the six sample rows with no filter. */
const six = (): RouteTable => ({
  'GET /api/work?limit=50': SIX,
  'GET /api/work/count': { total: 6 },
  'GET /api/work/tags': TAGS,
})

const row = (title: string): HTMLElement => {
  const li = screen.getByText(title).closest('li')
  if (!li) throw new Error(`no row for ${title}`)
  return li
}
const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Your work' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.work-title')?.textContent ?? '')
const where = (): string => screen.getByTestId('loc').textContent ?? ''

async function openSix(extra: RouteTable = {}): Promise<void> {
  await openWork({ ...six(), ...extra })
  await screen.findByRole('list', { name: 'Your work' })
}

describe('WorkScreen (the rows the server sent)', () => {
  it('lists everything, newest first, with its kind, its team and the words for its state', async () => {
    await openSix()
    expect(screen.getByRole('heading', { name: 'Work', level: 1 })).toBeInTheDocument()
    expect(titles()).toEqual([
      'Gmail to Slack digest agent',
      'Write the menu for my cafe',
      'Q3 pricing website',
      'Quote for the wedding',
      'Onboarding flow spec',
      'Tidy the shared drive',
    ])
    const menu = within(row('Write the menu for my cafe'))
    expect(menu.getByText('Task')).toBeInTheDocument()
    expect(menu.getByText('Web')).toBeInTheDocument()
    expect(menu.getByText('Done')).toBeInTheDocument()
    expect(within(row('Tidy the shared drive')).getByText('Did not finish')).toHaveClass('work-pill-failed')
  })

  it('finds work by its words: the box asks the server, after a pause, and the address keeps the words', async () => {
    await openSix({
      'GET /api/work?q=MENU+cafe&limit=50': [SIX[1]],
      'GET /api/work/count?q=MENU+cafe': { total: 1 },
    })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find work by words' }), { target: { value: 'MENU cafe' } })
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe']))
    expect(where()).toBe('/work?q=MENU+cafe')
  })

  it('filters by a tag and by a state, and clears both', async () => {
    await openSix({
      'GET /api/work?tag=cafe&limit=50': [SIX[1], SIX[4]],
      'GET /api/work/count?tag=cafe': { total: 2 },
      'GET /api/work?tag=cafe&status=done&limit=50': [SIX[1]],
      'GET /api/work/count?tag=cafe&status=done': { total: 1 },
    })
    const bar = screen.getByRole('group', { name: 'Show work by tag' })
    fireEvent.click(within(bar).getByRole('button', { name: /^cafe/ }))
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe', 'Onboarding flow spec']))
    expect(within(bar).getByRole('button', { name: /^cafe/ })).toHaveAttribute('aria-pressed', 'true')
    expect(where()).toBe('/work?tag=cafe')

    fireEvent.change(screen.getByRole('combobox', { name: 'Show work by state' }), { target: { value: 'done' } })
    await waitFor(() => expect(titles()).toEqual(['Write the menu for my cafe']))
    expect(where()).toBe('/work?tag=cafe&status=done')

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(titles()).toHaveLength(6))
    expect(where()).toBe('/work')
  })

  it("tells apart the two states that share the server's words", async () => {
    await openSix()
    const options = within(screen.getByRole('combobox', { name: 'Show work by state' }))
      .getAllByRole('option')
      .map((o) => o.textContent)
    // every state the server can return is offered (not only the ones on screen); the two that share words are told apart
    expect(options).toHaveLength(15)
    expect(options).toContain('Waiting for your answer (tasks)')
    expect(options).toContain('Waiting for your answer (projects)')
    expect(options).not.toContain('Waiting for your answer')
  })

  it('a tag on a row filters the list by that tag', async () => {
    await openSix({ 'GET /api/work?tag=weekly&limit=50': [SIX[0]], 'GET /api/work/count?tag=weekly': { total: 1 } })
    fireEvent.click(within(row('Gmail to Slack digest agent')).getByRole('button', { name: 'weekly' }))
    await waitFor(() => expect(where()).toBe('/work?tag=weekly'))
    await waitFor(() => expect(titles()).toEqual(['Gmail to Slack digest agent']))
  })

  it("a task row opens its team's page and a project row its plan; the server's old link is never followed", async () => {
    await openSix()
    const menu = screen.getByRole('link', { name: 'Write the menu for my cafe' })
    expect(menu).toHaveAttribute('href', '/team/web')
    expect(screen.getByRole('link', { name: 'Tidy the shared drive' })).toHaveAttribute('href', '/team/ops')
    expect(screen.getByRole('link', { name: 'Q3 pricing website' })).toHaveAttribute('href', '/project/prj_0a1b2c3d4e5f')
    expect(document.querySelector('a[href^="/d/"]')).toBeNull()

    fireEvent.click(menu)
    expect(where()).toBe('/team/web')
    expect(screen.getByText('team page')).toBeInTheDocument()
  })

  it('a project opens its plan page', async () => {
    await openSix()
    fireEvent.click(screen.getByRole('link', { name: 'Q3 pricing website' }))
    expect(where()).toBe('/project/prj_0a1b2c3d4e5f')
  })

  it('a task that names no team has no page to open', async () => {
    const noTeam = { ...(SIX[3] as Record<string, unknown>), dept: undefined }
    await openSix({ 'GET /api/work?limit=50': [noTeam] })
    expect(within(row('Quote for the wedding')).queryByRole('link')).not.toBeInTheDocument()
  })

  it('adds tags as typed, saves them with the token, and shows them as the server keeps them', async () => {
    let wedding: string[] = []
    const h = await openWork({
      'GET /api/work?limit=50': () => SIX.map((r) => (r.id === 'tsk_8b2e44d0a6c1' ? { ...r, tags: wedding } : r)),
      'GET /api/work/count': { total: 6 },
      'GET /api/work/tags': () => wedding.map((tag) => ({ tag, count: 1 })),
      'PUT /api/work/task/tsk_8b2e44d0a6c1/tags': (init) => {
        wedding = ['big day', 'wedding']
        expect(new Headers(init.headers).get('X-Sutra-Token')).toBe('test-token')
        return { tags: wedding }
      },
    })
    await screen.findByRole('list', { name: 'Your work' })
    fireEvent.click(within(row('Quote for the wedding')).getByRole('button', { name: 'Add tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Quote for the wedding' })
    const box = within(editor).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'Wedding,  Big   Day' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(editor).getByRole('button', { name: 'Remove wedding' })).toBeInTheDocument()
    expect(within(editor).getByRole('button', { name: 'Remove big day' })).toBeInTheDocument()

    fireEvent.click(within(editor).getByRole('button', { name: 'Save tags' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: /Tags for/ })).not.toBeInTheDocument())
    const put = h.calls().find((c) => c.method === 'PUT')
    expect(put?.url).toBe('/api/work/task/tsk_8b2e44d0a6c1/tags')
    expect(put?.body).toEqual({ tags: ['Wedding', 'Big Day'] }) // as typed: the server looks for the shape of a key before it lower-cases
    const tags = within(row('Quote for the wedding'))
      .getAllByRole('button', { pressed: false })
      .map((b) => b.textContent)
    expect(tags).toEqual(['big day', 'wedding'])
    await waitFor(() =>
      expect(within(screen.getByRole('group', { name: 'Show work by tag' })).getByRole('button', { name: /^wedding/ })).toBeInTheDocument(),
    )
    expect(within(row('Quote for the wedding')).getByRole('button', { name: 'Change tags' })).toHaveFocus()
  })

  it('offers the tags already in use, removes a tag, and cancels without saving', async () => {
    const h = await openWork(six())
    await screen.findByRole('list', { name: 'Your work' })
    fireEvent.click(within(row('Write the menu for my cafe')).getByRole('button', { name: 'Change tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Write the menu for my cafe' })
    fireEvent.click(within(editor).getByRole('button', { name: 'Add weekly' }))
    expect(within(editor).getByRole('button', { name: 'Remove weekly' })).toBeInTheDocument()
    fireEvent.click(within(editor).getByRole('button', { name: 'Remove cafe' }))
    expect(within(editor).queryByRole('button', { name: 'Remove cafe' })).not.toBeInTheDocument()
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }))
    expect(within(row('Write the menu for my cafe')).getByRole('button', { name: 'cafe' })).toBeInTheDocument()
    expect(h.calls().filter((c) => c.method === 'PUT')).toEqual([])
  })

  it("refuses a tag the server would refuse, in the server's words, and keeps the editor open", async () => {
    await openSix()
    fireEvent.click(within(row('Quote for the wedding')).getByRole('button', { name: 'Add tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Quote for the wedding' })
    const box = within(editor).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'bad/tag' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(editor).getByRole('alert')).toHaveTextContent('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    expect(within(editor).queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
  })

  it('shows the server refusing a save, in plain words', async () => {
    await openSix({
      'PUT /api/work/task/tsk_8b2e44d0a6c1/tags': () => jsonResponse({ error: { code: 'invalid', message: 'no' } }, 422),
    })
    fireEvent.click(within(row('Quote for the wedding')).getByRole('button', { name: 'Add tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Quote for the wedding' })
    fireEvent.change(within(editor).getByRole('textbox', { name: 'Add a tag' }), { target: { value: 'wedding' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save tags' }))
    expect(await within(editor).findByRole('alert')).toHaveTextContent('Sutra Pro did not keep those tags.')
  })

  it('asks a finished project how it went; a project still going has no such button', async () => {
    await openSix({ 'GET /api/projects/prj_ffeeddccbbaa/summary': SUMMARY })
    expect(within(row('Gmail to Slack digest agent')).queryByRole('button', { name: 'How did it go?' })).not.toBeInTheDocument()
    expect(within(row('Write the menu for my cafe')).queryByRole('button', { name: 'How did it go?' })).not.toBeInTheDocument()
    fireEvent.click(within(row('Onboarding flow spec')).getByRole('button', { name: 'How did it go?' }))
    const panel = within(row('Onboarding flow spec'))
    expect(await panel.findByText('It finished, but some steps did not.')).toBeInTheDocument()
    expect(panel.getByText('You were asked 2 questions and Sutra Pro answered 1 for you.')).toBeInTheDocument()
    expect(panel.getByText('7 credits · about $1.65 · 2 tries')).toBeInTheDocument()
    fireEvent.click(panel.getByRole('button', { name: 'Hide how it went' }))
    expect(panel.queryByText('It finished, but some steps did not.')).not.toBeInTheDocument()
  })
})

/** A pager over `total` rows, on page 1, every action a spy. */
function pager(total: number | null): PagedList {
  return {
    page: 1,
    size: 50,
    pages: 1,
    offset: 0,
    limit: 50,
    first: total ? 1 : 0,
    last: total ?? 50,
    total,
    sizes: [50],
    setPage: vi.fn(),
    setSize: vi.fn(),
  }
}

/** A WorkView in a given state, every action a spy (WorkScreenView draws exactly what it is given). */
function view(over: Partial<WorkView> = {}): WorkView {
  return {
    load: 'ready',
    items: [],
    vocabulary: [],
    refreshing: false,
    notice: '',
    query: '',
    filter: { q: '', tag: '', status: '' },
    filtered: false,
    pager: pager(0),
    summaries: {},
    stateCounts: {},
    readStateCounts: vi.fn(),
    setQuery: vi.fn(),
    toggleTag: vi.fn(),
    setStatus: vi.fn(),
    clearFilters: vi.fn(),
    reload: vi.fn(),
    saveTags: vi.fn(async () => null),
    loadSummary: vi.fn(),
    ...over,
  }
}

function Probe() {
  return <div data-testid="loc">{useLocation().pathname}</div>
}

function renderView(v: WorkView) {
  return render(
    <MemoryRouter initialEntries={['/work']}>
      <Routes>
        <Route path="/work" element={<WorkScreenView view={v} />} />
        <Route path="/new" element={<div>new project</div>} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  )
}

describe('WorkScreenView states', () => {
  it('a fresh install: a calm empty state, no search, and a way to start', () => {
    renderView(view())
    expect(screen.getByRole('heading', { name: 'No work yet' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Your work' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start a project' }))
    expect(screen.getByTestId('loc').textContent).toBe('/new')
  })

  it('loading: placeholders, no rows', () => {
    renderView(view({ load: 'loading' }))
    expect(screen.getByLabelText('Loading your work')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('heading', { name: 'No work yet' })).not.toBeInTheDocument()
  })

  it('a server without the Work switch says so', () => {
    renderView(view({ load: 'off' }))
    expect(screen.getByRole('heading', { name: 'The work list is switched off' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('a failed load offers to try again', () => {
    const v = view({ load: 'error' })
    renderView(v)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(v.reload).toHaveBeenCalledTimes(1)
  })

  it('nothing matching the filters says so and clears them', () => {
    const v = view({ filtered: true, query: 'zzz', filter: { q: 'zzz', tag: '', status: '' } })
    renderView(v)
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    expect(v.clearFilters).toHaveBeenCalledTimes(1)
  })

  it('a tag in use as the filter stays on the bar after its last item lost it', () => {
    const v = view({ filtered: true, filter: { q: '', tag: 'gone', status: '' }, vocabulary: [{ tag: 'cafe', count: 2 }] })
    renderView(v)
    fireEvent.click(within(screen.getByRole('group', { name: 'Show work by tag' })).getByRole('button', { name: /^gone/ }))
    expect(v.toggleTag).toHaveBeenCalledWith('gone')
  })
})
