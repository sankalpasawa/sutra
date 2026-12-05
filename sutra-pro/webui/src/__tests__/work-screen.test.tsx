import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { WorkScreen, WorkScreenView } from '../screens/WorkScreen'
import type { WorkView } from '../hooks/useWork'

function LocationProbe() {
  return <div data-testid="loc">{useLocation().pathname}</div>
}

function renderWork() {
  return render(
    <MemoryRouter initialEntries={['/work']}>
      <Routes>
        <Route path="/work" element={<WorkScreen />} />
        <Route path="/project/:id" element={<div>project page</div>} />
        <Route path="/new" element={<div>new project</div>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  )
}

const row = (title: string): HTMLElement => {
  const li = screen.getByText(title).closest('li')
  if (!li) throw new Error(`no row for ${title}`)
  return li
}
const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Your work' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.work-title')?.textContent ?? '')

describe('WorkScreen (sample rows: vite dev / tests)', () => {
  it('lists everything, newest first, with its kind, its team and the words for its state', () => {
    renderWork()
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

  it('finds work by its words', () => {
    renderWork()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find work by words' }), { target: { value: 'MENU cafe' } })
    expect(titles()).toEqual(['Write the menu for my cafe'])
  })

  it('filters by a tag and by a state, and clears both', () => {
    renderWork()
    const bar = screen.getByRole('group', { name: 'Show work by tag' })
    fireEvent.click(within(bar).getByRole('button', { name: /^cafe/ }))
    expect(within(bar).getByRole('button', { name: /^cafe/ })).toHaveAttribute('aria-pressed', 'true')
    expect(titles()).toEqual(['Write the menu for my cafe', 'Onboarding flow spec'])

    fireEvent.change(screen.getByRole('combobox', { name: 'Show work by state' }), { target: { value: 'done' } })
    expect(titles()).toEqual(['Write the menu for my cafe'])

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(titles()).toHaveLength(6)
  })

  it("tells apart the two states that share the server's words", () => {
    renderWork()
    const options = within(screen.getByRole('combobox', { name: 'Show work by state' }))
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(options).toEqual([
      'Any state',
      'Working',
      'Waiting for your answer (tasks)',
      'Waiting for your answer (projects)',
      'Done',
      'Done, with some things left open',
      'Did not finish',
    ])
  })

  it('a tag on a row filters the list by that tag', () => {
    renderWork()
    fireEvent.click(within(row('Gmail to Slack digest agent')).getByRole('button', { name: 'weekly' }))
    expect(titles()).toEqual(['Gmail to Slack digest agent'])
  })

  it('opens a project from its row; a task has no page to open', () => {
    renderWork()
    expect(within(row('Quote for the wedding')).queryByRole('link')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Q3 pricing website' }))
    expect(screen.getByTestId('loc').textContent).toBe('/project/q3-pricing')
  })

  it('adds tags as typed, shows them as the server keeps them, and puts them on the tag bar', async () => {
    renderWork()
    fireEvent.click(within(row('Quote for the wedding')).getByRole('button', { name: 'Add tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Quote for the wedding' })
    const box = within(editor).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'Wedding,  Big   Day' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(editor).getByRole('button', { name: 'Remove wedding' })).toBeInTheDocument()
    expect(within(editor).getByRole('button', { name: 'Remove big day' })).toBeInTheDocument()

    fireEvent.click(within(editor).getByRole('button', { name: 'Save tags' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: /Tags for/ })).not.toBeInTheDocument())
    const tags = within(row('Quote for the wedding'))
      .getAllByRole('button', { pressed: false })
      .map((b) => b.textContent)
    expect(tags).toEqual(['big day', 'wedding'])
    expect(within(screen.getByRole('group', { name: 'Show work by tag' })).getByRole('button', { name: /^wedding/ })).toBeInTheDocument()
    expect(within(row('Quote for the wedding')).getByRole('button', { name: 'Change tags' })).toHaveFocus()
  })

  it('offers the tags already in use, removes a tag, and cancels without saving', () => {
    renderWork()
    fireEvent.click(within(row('Write the menu for my cafe')).getByRole('button', { name: 'Change tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Write the menu for my cafe' })
    fireEvent.click(within(editor).getByRole('button', { name: 'Add weekly' }))
    expect(within(editor).getByRole('button', { name: 'Remove weekly' })).toBeInTheDocument()
    fireEvent.click(within(editor).getByRole('button', { name: 'Remove cafe' }))
    expect(within(editor).queryByRole('button', { name: 'Remove cafe' })).not.toBeInTheDocument()
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }))
    expect(within(row('Write the menu for my cafe')).getByRole('button', { name: 'cafe' })).toBeInTheDocument()
  })

  it("refuses a tag the server would refuse, in the server's words, and keeps the editor open", () => {
    renderWork()
    fireEvent.click(within(row('Quote for the wedding')).getByRole('button', { name: 'Add tags' }))
    const editor = screen.getByRole('form', { name: 'Tags for Quote for the wedding' })
    const box = within(editor).getByRole('textbox', { name: 'Add a tag' })
    fireEvent.change(box, { target: { value: 'bad/tag' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(editor).getByRole('alert')).toHaveTextContent('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    expect(within(editor).queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
  })

  it('asks a finished project how it went; a project still going has no such button', () => {
    renderWork()
    expect(within(row('Gmail to Slack digest agent')).queryByRole('button', { name: 'How did it go?' })).not.toBeInTheDocument()
    expect(within(row('Write the menu for my cafe')).queryByRole('button', { name: 'How did it go?' })).not.toBeInTheDocument()
    const ask = within(row('Onboarding flow spec')).getByRole('button', { name: 'How did it go?' })
    fireEvent.click(ask)
    const panel = within(row('Onboarding flow spec'))
    expect(panel.getByText('It finished, but some steps did not.')).toBeInTheDocument()
    expect(panel.getByText('You were asked 2 questions and Sutra Pro answered 1 for you.')).toBeInTheDocument()
    expect(panel.getByText('7 credits · about $1.65 · 2 tries')).toBeInTheDocument()
    fireEvent.click(panel.getByRole('button', { name: 'Hide how it went' }))
    expect(panel.queryByText('It finished, but some steps did not.')).not.toBeInTheDocument()
  })
})

/** A WorkView in a given state, every action a spy (WorkScreenView draws exactly what it is given). */
function view(over: Partial<WorkView> = {}): WorkView {
  return {
    load: 'ready',
    items: [],
    more: false,
    vocabulary: [],
    statuses: [],
    refreshing: false,
    notice: '',
    query: '',
    filter: { q: '', tag: '', status: '' },
    filtered: false,
    shown: 50,
    capped: false,
    summaries: {},
    setQuery: vi.fn(),
    toggleTag: vi.fn(),
    setStatus: vi.fn(),
    clearFilters: vi.fn(),
    showMore: vi.fn(),
    reload: vi.fn(),
    saveTags: vi.fn(async () => null),
    loadSummary: vi.fn(),
    ...over,
  }
}

function renderView(v: WorkView) {
  return render(
    <MemoryRouter initialEntries={['/work']}>
      <Routes>
        <Route path="/work" element={<WorkScreenView view={v} />} />
        <Route path="/new" element={<div>new project</div>} />
      </Routes>
      <LocationProbe />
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
