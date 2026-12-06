/** Work is paged, not endless: numbered pages of 50 over `GET /api/work` with the total from `GET /api/work/count`, and the filters
 *  (`q`, `tag`, `status`) and the page in the address (`#/work?...`).
 *
 *  The app as served: the live harness answers by EXACT method + URL (src/test/liveHarness.ts); a URL it does not know fails the test.
 *  230 rows are held by the "server": five pages, the last with 30. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { closeWork, openWork, workRow } from '../test/openWork'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { STATUS_ORDER } from '../api/work'

afterEach(closeWork)

const ROWS = Array.from({ length: 230 }, (_, i) => workRow(i + 1))
const slice = (from: number, to: number): unknown[] => ROWS.slice(from, to)
const TAGS = 'GET /api/work/tags'

/** The server over ROWS with no filter: every window of 50. */
const unfiltered: RouteTable = {
  'GET /api/work?limit=50': slice(0, 50),
  'GET /api/work?limit=50&offset=50': slice(50, 100),
  'GET /api/work?limit=50&offset=100': slice(100, 150),
  'GET /api/work?limit=50&offset=150': slice(150, 200),
  'GET /api/work?limit=50&offset=200': slice(200, 230),
  'GET /api/work/count': { total: 230 },
  [TAGS]: [],
}

const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Your work' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.work-title')?.textContent ?? '')
const where = (): string => screen.getByTestId('loc').textContent ?? ''
const counter = (): string => document.querySelector('.ui-pager-count')?.textContent ?? ''
const reads = (h: Harness): string[] => h.calls().map((c) => `${c.method} ${c.url}`).filter((c) => !c.endsWith('/api/work/tags')).sort()

async function ready(): Promise<void> {
  await screen.findByRole('list', { name: 'Your work' })
}

describe('numbered pages over the server', () => {
  it('page 1 is two reads: the first 50 and the count, and nothing else but the tag list', async () => {
    const h = await openWork(unfiltered)
    await ready()
    expect(h.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([
      'GET /api/work/count',
      'GET /api/work/tags',
      'GET /api/work?limit=50',
    ])
    expect(titles()).toHaveLength(50)
    expect(titles()[0]).toBe('Project 1')
    expect(counter()).toBe('1–50 of 230')
    expect(h.unmatched()).toEqual([])
  })

  it('Next reads the window at offset 50, shows "51–100 of 230" and puts the page in the address', async () => {
    const h = await openWork(unfiltered)
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(titles()[0]).toBe('Project 51'))
    expect(reads(h)).toContain('GET /api/work?limit=50&offset=50')
    expect(titles()).toHaveLength(50)
    expect(counter()).toBe('51–100 of 230')
    expect(where()).toBe('/work?page=2')
  })

  it('a deep link to page 2 asks for that window at once (not page 1 first)', async () => {
    const h = await openWork(unfiltered, { entry: '/work?page=2' })
    await waitFor(() => expect(titles()[0]).toBe('Project 51'))
    expect(reads(h)).toEqual(['GET /api/work/count', 'GET /api/work?limit=50&offset=50'])
    expect(where()).toBe('/work?page=2')
  })

  it('a page past the end clamps once the count arrives and reads the last page', async () => {
    let release: (rows: unknown[]) => void = () => {}
    const last = new Promise<unknown[]>((resolve) => {
      release = resolve
    })
    const h = await openWork(
      { ...unfiltered, 'GET /api/work?limit=50&offset=400': [], 'GET /api/work?limit=50&offset=200': () => last },
      { entry: '/work?page=9' },
    )
    // the empty answer for page 9 and the count are in, the clamped page 5 is still on its way: the screen must not call the list empty
    await waitFor(() => expect(reads(h)).toContain('GET /api/work?limit=50&offset=200'))
    expect(screen.queryByRole('heading', { name: 'No work yet' })).toBeNull()
    expect(screen.queryByText(/Nothing matches/)).toBeNull()
    expect(screen.queryByRole('list', { name: 'Your work' })).toBeNull()
    release(slice(200, 230))
    await waitFor(() => expect(titles()[0]).toBe('Project 201'))
    expect(titles()).toHaveLength(30)
    expect(reads(h)).toEqual([
      'GET /api/work/count',
      'GET /api/work/count',
      'GET /api/work?limit=50&offset=200',
      'GET /api/work?limit=50&offset=400',
    ])
    expect(counter()).toBe('201–230 of 230')
    await waitFor(() => expect(where()).toBe('/work?page=5'))
  })

  it('has no "Show more" and no cap note, on any page', async () => {
    await openWork(unfiltered)
    await ready()
    expect(screen.queryByText(/show more/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()
    expect(screen.queryByText(/Showing the newest/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Page 5' }))
    await waitFor(() => expect(titles()[0]).toBe('Project 201'))
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()
  })

  it('a list that fits one page has no page buttons, only its count and the rows-per-page choice', async () => {
    await openWork({ 'GET /api/work?limit=50': slice(0, 3), 'GET /api/work/count': { total: 3 }, [TAGS]: [] })
    await ready()
    expect(titles()).toHaveLength(3)
    expect(document.querySelector('.ui-pager-nav')).toBeNull()
    expect(counter()).toBe('1–3 of 3')
    expect(screen.getByRole('combobox', { name: 'Work per page' })).toHaveValue('50')
    expect(screen.getByText('3 items')).toBeInTheDocument()
  })
})

describe('rows per page: 25, 50 or 100, in the address', () => {
  const sizeBox = (): HTMLElement => screen.getByRole('combobox', { name: 'Work per page' })

  it('offers exactly 25, 50 and 100, with 50 chosen', async () => {
    await openWork(unfiltered)
    await ready()
    expect(within(sizeBox()).getAllByRole('option').map((o) => o.textContent)).toEqual(['25', '50', '100'])
    expect(sizeBox()).toHaveValue('50')
  })

  it('choosing 25 reads limit=25 from page 1 and puts size=25 in the address; 100 reads limit=100; 50 clears it', async () => {
    const h = await openWork({
      ...unfiltered,
      'GET /api/work?limit=25': slice(0, 25),
      'GET /api/work?limit=100': slice(0, 100),
    })
    await ready()
    fireEvent.change(sizeBox(), { target: { value: '25' } })
    await waitFor(() => expect(titles()).toHaveLength(25))
    expect(reads(h)).toContain('GET /api/work?limit=25')
    expect(where()).toBe('/work?size=25')
    expect(counter()).toBe('1–25 of 230')
    fireEvent.change(sizeBox(), { target: { value: '100' } })
    await waitFor(() => expect(titles()).toHaveLength(100))
    expect(reads(h)).toContain('GET /api/work?limit=100')
    expect(where()).toBe('/work?size=100')
    fireEvent.change(sizeBox(), { target: { value: '50' } })
    await waitFor(() => expect(titles()).toHaveLength(50))
    expect(where()).toBe('/work')
  })

  it('a deep link to size=25 page 3 reads limit=25&offset=50 at once', async () => {
    const h = await openWork({ ...unfiltered, 'GET /api/work?limit=25&offset=50': slice(50, 75) }, { entry: '/work?size=25&page=3' })
    await waitFor(() => expect(titles()[0]).toBe('Project 51'))
    expect(reads(h)).toEqual(['GET /api/work/count', 'GET /api/work?limit=25&offset=50'])
    expect(titles()).toHaveLength(25)
    expect(counter()).toBe('51–75 of 230')
    expect(where()).toBe('/work?size=25&page=3')
  })

  it('a size that is not on offer is replaced by 50 (Back does not walk through it)', async () => {
    await openWork(unfiltered, { entry: '/work?size=30' })
    await ready()
    expect(titles()).toHaveLength(50)
    await waitFor(() => expect(where()).toBe('/work'))
  })

  it('choosing a state keeps the page size and drops the page', async () => {
    const h = await openWork(
      { ...unfiltered, 'GET /api/work?limit=25&offset=25': slice(25, 50), 'GET /api/work?status=done&limit=25': slice(0, 20), 'GET /api/work/count?status=done': { total: 20 } },
      { entry: '/work?size=25&page=2' },
    )
    await waitFor(() => expect(titles()[0]).toBe('Project 26'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Show work by state' }), { target: { value: 'done' } })
    await waitFor(() => expect(titles()).toHaveLength(20))
    expect(reads(h)).toContain('GET /api/work?status=done&limit=25')
    expect(where()).toBe('/work?status=done&size=25')
  })
})

describe('the filters are in the address', () => {
  const FILTERED = 'tag=ops&q=pizza&status=done'

  it('q, tag and status go to the page read AND to the count', async () => {
    const h = await openWork(
      {
        [`GET /api/work?${FILTERED}&limit=50`]: slice(0, 50),
        [`GET /api/work/count?${FILTERED}`]: { total: 230 },
        [TAGS]: [],
      },
      { entry: '/work?tag=ops&q=pizza&status=done' },
    )
    await ready()
    expect(reads(h)).toEqual([`GET /api/work/count?${FILTERED}`, `GET /api/work?${FILTERED}&limit=50`])
    // the search box and the chosen state show what the address says
    expect(screen.getByRole('searchbox', { name: 'Find work by words' })).toHaveValue('pizza')
    expect(screen.getByRole('combobox', { name: 'Show work by state' })).toHaveValue('done')
  })

  it('page 2 of a filtered list carries the filters and the offset, and the address keeps all four', async () => {
    const h = await openWork(
      {
        [`GET /api/work?${FILTERED}&limit=50&offset=50`]: slice(50, 100),
        [`GET /api/work/count?${FILTERED}`]: { total: 230 },
        [TAGS]: [],
      },
      { entry: '/work?tag=ops&q=pizza&status=done&page=2' },
    )
    await waitFor(() => expect(titles()[0]).toBe('Project 51'))
    expect(reads(h)).toEqual([`GET /api/work/count?${FILTERED}`, `GET /api/work?${FILTERED}&limit=50&offset=50`])
    expect(counter()).toBe('51–100 of 230')
    expect(where()).toBe('/work?tag=ops&q=pizza&status=done&page=2')
  })

  it('the state menu lists every state from page 1, even one that only the later pages hold, and choosing it asks the server', async () => {
    // page 1 holds only 'done' rows; the 10 oldest rows ('crashed') are on page 5. The menu must not wait for them to be loaded.
    const h = await openWork({
      ...unfiltered,
      'GET /api/work?status=crashed&limit=50': [workRow(221, { status: 'crashed', status_word: 'Did not finish' })],
      'GET /api/work/count?status=crashed': { total: 10 },
    })
    await ready()
    const menu = screen.getByRole('combobox', { name: 'Show work by state' })
    expect(within(menu).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Any state',
      'Working',
      'Starting',
      'Waiting to start',
      'Waiting for another step',
      'Waiting for your answer (tasks)',
      'Waiting for your answer (projects)',
      'Planning',
      'Being checked',
      'Done',
      'Done, with some things left open',
      'Stopped',
      'Did not finish',
      'Could not finish',
      'Cancelled',
    ])
    fireEvent.change(menu, { target: { value: 'crashed' } })
    await waitFor(() => expect(titles()).toEqual(['Project 221']))
    expect(reads(h)).toContain('GET /api/work?status=crashed&limit=50')
    expect(reads(h)).toContain('GET /api/work/count?status=crashed')
    expect(where()).toBe('/work?status=crashed')
  })

  it('choosing a state on page 2 drops the page: page 1 of the new list is read', async () => {
    const h = await openWork(
      {
        ...unfiltered,
        'GET /api/work?status=done&limit=50': slice(0, 20),
        'GET /api/work/count?status=done': { total: 20 },
      },
      { entry: '/work?page=2' },
    )
    await waitFor(() => expect(titles()[0]).toBe('Project 51'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Show work by state' }), { target: { value: 'done' } })
    await waitFor(() => expect(titles()).toHaveLength(20))
    expect(titles()[0]).toBe('Project 1')
    expect(reads(h)).toContain('GET /api/work?status=done&limit=50')
    expect(reads(h)).not.toContain('GET /api/work?status=done&limit=50&offset=50')
    expect(where()).toBe('/work?status=done')
  })

  it('Clear filters returns to the whole list on page 1 and empties the address', async () => {
    await openWork(
      {
        ...unfiltered,
        'GET /api/work?tag=ops&limit=50&offset=100': [],
        'GET /api/work?tag=ops&limit=50': slice(0, 4),
        'GET /api/work/count?tag=ops': { total: 4 },
      },
      { entry: '/work?tag=ops&page=3' },
    )
    // page 3 of 4 rows: the pager clamps to page 1 once the count is known
    await waitFor(() => expect(titles()).toHaveLength(4))
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    await waitFor(() => expect(titles()).toHaveLength(50))
    expect(where()).toBe('/work')
  })

  it('typing in the search box writes q into the address after the pause, and reads the filtered list', async () => {
    const h = await openWork({
      ...unfiltered,
      'GET /api/work?q=pizza&limit=50': slice(0, 7),
      'GET /api/work/count?q=pizza': { total: 7 },
    })
    await ready()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find work by words' }), { target: { value: 'pizza' } })
    expect(reads(h)).not.toContain('GET /api/work?q=pizza&limit=50') // not before the pause
    await waitFor(() => expect(titles()).toHaveLength(7))
    expect(reads(h)).toContain('GET /api/work/count?q=pizza')
    expect(where()).toBe('/work?q=pizza')
  })
})

describe('an older answer never replaces a newer one', () => {
  it('page 2 answering after the owner went back to page 1 is ignored', async () => {
    let release: (rows: unknown[]) => void = () => {}
    const slow = new Promise<unknown[]>((resolve) => {
      release = resolve
    })
    await openWork({ ...unfiltered, 'GET /api/work?limit=50&offset=50': () => slow })
    await ready()
    expect(titles()[0]).toBe('Project 1')

    fireEvent.click(screen.getByRole('button', { name: 'Next' })) // page 2: its answer is held
    await waitFor(() => expect(where()).toBe('/work?page=2'))
    fireEvent.click(screen.getByRole('button', { name: 'Prev' })) // page 1 again, answered at once
    await waitFor(() => expect(where()).toBe('/work'))
    await waitFor(() => expect(counter()).toBe('1–50 of 230'))

    release(slice(50, 100)) // the slow answer to page 2 lands now
    await new Promise((r) => setTimeout(r, 50))
    expect(titles()[0]).toBe('Project 1')
    expect(counter()).toBe('1–50 of 230')
  })
})


describe('the state menu shows how many each state holds, read when it opens', () => {
  const STATES = [...STATUS_ORDER]
  const COUNT = 'GET /api/work/count'
  const count = (status: string, filters = ''): string => `${COUNT}?${filters}status=${status}`
  /** every state answers with its place in the order + 1 (running 1, starting 2, ...) */
  const counts = (filters = ''): RouteTable => Object.fromEntries(STATES.map((s, i) => [count(s, filters), { total: i + 1 }]))
  const optionTexts = (): string[] => within(screen.getByRole('combobox', { name: 'Show work by state' })).getAllByRole('option').map((o) => o.textContent ?? '')
  const stateReads = (h: Harness): string[] => reads(h).filter((c) => c.startsWith(COUNT) && c.includes('status='))

  it('reads no state count while the menu is closed', async () => {
    const h = await openWork({ ...unfiltered, ...counts() })
    await ready()
    expect(stateReads(h)).toEqual([])
    expect(optionTexts()[1]).toBe('Working')
  })

  it('opening the menu asks once per state, by exact URL, and shows "Working (1)" style counts', async () => {
    const h = await openWork({ ...unfiltered, ...counts() })
    await ready()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Show work by state' }))
    await waitFor(() => expect(optionTexts()[14]).toBe('Cancelled (14)'))
    expect(stateReads(h)).toEqual(STATES.map((s) => count(s)).sort())
    expect(optionTexts()).toEqual([
      'Any state',
      'Working (1)',
      'Starting (2)',
      'Waiting to start (3)',
      'Waiting for another step (4)',
      'Waiting for your answer (tasks) (5)',
      'Waiting for your answer (projects) (6)',
      'Planning (7)',
      'Being checked (8)',
      'Done (9)',
      'Done, with some things left open (10)',
      'Stopped (11)',
      'Did not finish (12)',
      'Could not finish (13)',
      'Cancelled (14)',
    ])
    expect(h.unmatched()).toEqual([])
  })

  it('a count that failed shows no number (never 0), and opening the menu again asks only for that one', async () => {
    let broken = true
    const table = counts()
    table[count('stopped')] = () => (broken ? errorEnvelope(500, 'internal', 'boom') : { total: 11 })
    const h = await openWork({ ...unfiltered, ...table })
    await ready()
    const menu = screen.getByRole('combobox', { name: 'Show work by state' })
    fireEvent.focus(menu)
    await waitFor(() => expect(optionTexts()[14]).toBe('Cancelled (14)'))
    expect(optionTexts()[11]).toBe('Stopped')
    expect(optionTexts().join('|')).not.toContain('Stopped (0)')
    broken = false
    fireEvent.mouseDown(menu)
    await waitFor(() => expect(optionTexts()[11]).toBe('Stopped (11)'))
    expect(stateReads(h).filter((c) => c === count('stopped'))).toHaveLength(2)
    expect(stateReads(h).filter((c) => c === count('running'))).toHaveLength(1)
  })

  it('the counts are for the search words and the tag in use, in the server\'s own order: tag, q, status', async () => {
    const filters = 'tag=ops&q=pizza&'
    const h = await openWork(
      { 'GET /api/work?tag=ops&q=pizza&limit=50': slice(0, 3), 'GET /api/work/count?tag=ops&q=pizza': { total: 3 }, [TAGS]: [], ...counts(filters) },
      { entry: '/work?tag=ops&q=pizza' },
    )
    await ready()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Show work by state' }))
    await waitFor(() => expect(optionTexts()[14]).toBe('Cancelled (14)'))
    expect(stateReads(h)).toEqual(STATES.map((s) => count(s, filters)).sort())
    expect(h.unmatched()).toEqual([])
  })
})
