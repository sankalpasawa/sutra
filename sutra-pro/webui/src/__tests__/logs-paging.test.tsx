/** The Atom log table uses the ONE pager (components/ui/Pagination.tsx): 25/50/100 rows a page over the loaded window, and a page past the
 *  loaded rows makes the pager read the window below (`GET /api/atoms/log?after=<from>&limit=500`), once, before it moves on.
 *
 *  The app as served: the live harness answers by EXACT method + URL (src/test/liveHarness.ts), and a URL it does not know fails the test.
 *  A log of 1,204 rows (seq 1..1204, odd seqs closed, even abandoned) opens on the window above seq 204: three reads of 500 (204, 704, 1204). */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { atomLogRoutes, atomRow, logRead } from '../test/fixtures/atomLog'
import type { WireRow } from '../test/fixtures/atomLog'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

// a page of 100 rows is rendered a dozen times in a test; a loaded CI machine needs more than the default 5 s
vi.setConfig({ testTimeout: 30000 })

afterEach(closeLogs)

const stateOf = (seq: number): string => (seq % 2 ? 'closed' : 'abandoned')
const rowsUpTo = (n: number, status: (seq: number) => string = stateOf): WireRow[] =>
  Array.from({ length: n }, (_, i) => atomRow(i + 1, { status: status(i + 1) }))

const BIG = rowsUpTo(1204)
/** The first load of BIG: the window above seq 204, read forward in pages of 500 until a short one. */
const FIRST = [204, 704, 1204]
const OLDER = 'GET /api/atoms/log?after=0&limit=500'

const seqs = (): number[] => screen.getAllByRole('button', { name: /the details of row/ }).map((b) => Number(b.textContent))
const count = (): string => document.querySelector('.ui-pager-count')?.textContent ?? ''
const logReads = (h: Harness): string[] => h.calls().filter((c) => c.url.startsWith('/api/atoms/log')).map((c) => `${c.method} ${c.url}`)
const range = (from: number, to: number): number[] => Array.from({ length: from - to + 1 }, (_, i) => from - i)
const perPage = (n: number): void => {
  fireEvent.change(screen.getByRole('combobox', { name: 'Atom log rows per page' }), { target: { value: String(n) } })
}

async function openBig(extra: RouteTable = {}): Promise<Harness> {
  const h = await openLogs({ ...atomLogRoutes(BIG, FIRST), ...extra })
  await screen.findByRole('table', { name: 'Atom log, newest first' })
  return h
}

describe('the Atom log pager', () => {
  it('shows rows 26-50 of the whole log on page 2, newest first', async () => {
    const h = await openBig()
    expect(seqs()).toEqual(range(1204, 1180))
    expect(count()).toBe('1–25 of 1,204')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(count()).toBe('26–50 of 1,204')
    expect(seqs()).toEqual(range(1179, 1155))
    // turning to a loaded page reads nothing: only the three reads of the first load
    expect(logReads(h)).toEqual(FIRST.map((a) => `GET /api/atoms/log?after=${a}&limit=500`))
  })

  it('Next on the last loaded page reads the window below ONCE (after=0), then shows the next page', async () => {
    const h = await openBig({ [OLDER]: () => logRead(BIG, 0) })
    perPage(100)
    expect(count()).toBe('1–100 of 1,204')
    for (let i = 0; i < 9; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(count()).toBe('901–1,000 of 1,204')
    expect(seqs()).toEqual(range(304, 205))
    expect(logReads(h)).toHaveLength(3) // the loaded pages needed no read

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(count()).toBe('1,001–1,100 of 1,204'))
    expect(seqs()).toEqual(range(204, 105))
    expect(logReads(h)).toEqual([...FIRST.map((a) => `GET /api/atoms/log?after=${a}&limit=500`), OLDER])
  })

  it('a numbered page past the loaded rows reads the window below once and lands on that page', async () => {
    const h = await openBig({ [OLDER]: () => logRead(BIG, 0) })
    fireEvent.click(screen.getByRole('button', { name: 'Page 49' }))
    await waitFor(() => expect(count()).toBe('1,201–1,204 of 1,204'))
    expect(seqs()).toEqual([4, 3, 2, 1])
    expect(logReads(h).filter((c) => c === OLDER)).toHaveLength(1)
  })

  it('a failed read of the older window keeps the page and the rows, says so, and is not retried', async () => {
    const h = await openBig({ [OLDER]: () => errorEnvelope(500, 'internal', 'the log could not be read') })
    perPage(100)
    for (let i = 0; i < 9; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(await screen.findByText('Older rows could not load (the app answered 500).')).toBeInTheDocument()
    expect(count()).toBe('901–1,000 of 1,204')
    expect(seqs()).toEqual(range(304, 205))
    expect(logReads(h).filter((c) => c === OLDER)).toHaveLength(1)
  })

  it('a filter that leaves more rows than a page returns to page 1', async () => {
    const rows = rowsUpTo(120)
    await openLogs(atomLogRoutes(rows, [0]))
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(count()).toBe('51–75 of 120')

    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'closed' } })
    expect(count()).toBe('1–25 of 60') // 60 odd seqs: three pages, and the third was open
    expect(seqs()).toEqual(range(119, 71).filter((s) => s % 2))

    fireEvent.change(screen.getByLabelText('State'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(count()).toBe('51–75 of 120')
  })

  it('has exactly one pager landmark and no "load older rows" control', async () => {
    await openBig()
    const navs = screen.getAllByRole('navigation')
    expect(navs).toHaveLength(1)
    expect(navs[0]).toHaveAccessibleName('Atom log rows pages')
    expect(within(navs[0]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Prev', '1', '2', '3', '4', '5', '49', 'Next'])
    expect(screen.queryByText(/load .* older rows/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /load .* older rows/i })).toBeNull()
    expect(screen.queryByText(/^Page \d+ of \d+$/)).toBeNull()
  })

  it('with a filter on and older rows unread, the last loaded page still has a Next that reads them', async () => {
    const h = await openBig({ [OLDER]: () => logRead(BIG, 0) })
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'closed' } })
    perPage(100)
    expect(count()).toBe('1–100 of 500') // the 500 loaded odd seqs: five pages
    expect(screen.getByText('Filters look at the 1,000 loaded rows (of 1,204). Next shows older ones.')).toBeInTheDocument()
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(count()).toBe('401–500 of 500')
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(count()).toBe('501–600 of 602'))
    expect(logReads(h).filter((c) => c === OLDER)).toHaveLength(1)
  })
})
