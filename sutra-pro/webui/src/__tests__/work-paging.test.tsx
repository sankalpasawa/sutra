/** Work is paged: 25 rows a page over `GET /api/work` with the total from `GET /api/work/count`, and the filters and the page in the
 *  address (`#/work?...`). 230 rows are held by the "server": ten pages, the last with 5. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { closeWork, counted, openWork, titles, where, workRow } from '../test/openWork'
import type { Harness, RouteTable } from '../test/liveHarness'

afterEach(closeWork)

const ROWS = Array.from({ length: 230 }, (_, i) => workRow(i + 1))
const slice = (from: number, to: number): unknown[] => ROWS.slice(from, to)
const TAGS = 'GET /api/work/tags'
const unfiltered: RouteTable = {
  'GET /api/work?limit=25': slice(0, 25),
  'GET /api/work?limit=25&offset=25': slice(25, 50),
  'GET /api/work?limit=25&offset=225': slice(225, 230),
  'GET /api/work/count': counted(230),
  [TAGS]: [],
}
const pages = (): HTMLElement => screen.getByRole('navigation', { name: 'Work pages' })
const next = (): void => void fireEvent.click(within(pages()).getByRole('button', { name: 'The next page' }))
const reads = (h: Harness): string[] => h.calls().map((c) => `${c.method} ${c.url}`).filter((c) => c !== TAGS).sort()
const ready = (): Promise<HTMLElement> => screen.findByRole('table', { name: 'Your work' })

describe('numbered pages over the server', () => {
  it('opens with ONE page of 25, the count and the tags, and nothing else', async () => {
    const h = await openWork(unfiltered)
    await ready()
    expect(h.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(['GET /api/work/count', TAGS, 'GET /api/work?limit=25'])
    expect(titles()).toHaveLength(25)
    expect(titles()[0]).toBe('Project 1')
    expect(pages().parentElement).toHaveTextContent('1 to 25 of 230')
    expect(within(pages()).getByRole('button', { name: /10/ })).toBeInTheDocument()
    expect(h.unmatched()).toEqual([])
  })

  it('the next page reads the window at offset 25 and stands in the address', async () => {
    const h = await openWork(unfiltered)
    await ready()
    next()
    await waitFor(() => expect(titles()[0]).toBe('Project 26'))
    expect(reads(h)).toContain('GET /api/work?limit=25&offset=25')
    expect(pages().parentElement).toHaveTextContent('26 to 50 of 230')
    expect(where()).toBe('/work?page=2')
  })

  it('a link to page 2 asks for that window at once (not page 1 first)', async () => {
    const h = await openWork(unfiltered, { entry: '/work?page=2' })
    await waitFor(() => expect(titles()[0]).toBe('Project 26'))
    expect(reads(h)).toEqual(['GET /api/work/count', 'GET /api/work?limit=25&offset=25'])
    expect(where()).toBe('/work?page=2')
  })

  it('a page past the end becomes the last page once the count is known, and is never called empty', async () => {
    let release: (rows: unknown[]) => void = () => {}
    const last = new Promise<unknown[]>((resolve) => {
      release = resolve
    })
    const h = await openWork({ ...unfiltered, 'GET /api/work?limit=25&offset=475': [], 'GET /api/work?limit=25&offset=225': () => last }, { entry: '/work?page=20' })
    await waitFor(() => expect(reads(h)).toContain('GET /api/work?limit=25&offset=225'))
    expect(screen.queryByText(/^Nothing/)).toBeNull()
    expect(screen.queryByRole('table', { name: 'Your work' })).toBeNull()
    release(slice(225, 230))
    await waitFor(() => expect(titles()[0]).toBe('Project 226'))
    expect(titles()).toHaveLength(5)
    expect(pages().parentElement).toHaveTextContent('226 to 230 of 230')
    await waitFor(() => expect(where()).toBe('/work?page=10'))
  })

  it('a list that fits one page has no pager', async () => {
    await openWork({ 'GET /api/work?limit=25': slice(0, 3), 'GET /api/work/count': counted(3), [TAGS]: [] })
    await ready()
    expect(titles()).toHaveLength(3)
    expect(screen.queryByRole('navigation', { name: 'Work pages' })).toBeNull()
  })
})

describe('the filters are in the address', () => {
  const FILTERED = 'tag=ops&q=pizza&state=done'
  const filtered: RouteTable = { [`GET /api/work/count?${FILTERED}`]: counted(230), 'GET /api/work/count': counted(400), [TAGS]: [] }

  it('q, tag and state go to the page read AND to the count, and the controls show them', async () => {
    const h = await openWork({ ...filtered, [`GET /api/work?${FILTERED}&limit=25`]: slice(0, 25) }, { entry: `/work?${FILTERED}` })
    await ready()
    expect(reads(h)).toEqual(expect.arrayContaining([`GET /api/work/count?${FILTERED}`, `GET /api/work?${FILTERED}&limit=25`]))
    expect(screen.getByRole('searchbox', { name: 'Find in your work' })).toHaveValue('pizza')
    expect(screen.getByRole('combobox', { name: 'Tag' })).toHaveValue('ops')
    expect(screen.getByRole('radio', { name: /^Done/ })).toBeChecked()
  })

  it('page 2 of a filtered list carries the filters and the offset, and the address keeps all four', async () => {
    await openWork({ ...filtered, [`GET /api/work?${FILTERED}&limit=25&offset=25`]: slice(25, 50) }, { entry: `/work?${FILTERED}&page=2` })
    await waitFor(() => expect(titles()[0]).toBe('Project 26'))
    expect(pages().parentElement).toHaveTextContent('26 to 50 of 230')
    expect(where()).toBe(`/work?${FILTERED}&page=2`)
  })

  it('choosing a state on page 2 drops the page: page 1 of the new list is read', async () => {
    const h = await openWork({ ...unfiltered, 'GET /api/work?state=stopped&limit=25': slice(0, 20), 'GET /api/work/count?state=stopped': counted(20) }, { entry: '/work?page=2' })
    await waitFor(() => expect(titles()[0]).toBe('Project 26'))
    fireEvent.click(screen.getByRole('radio', { name: /^Stopped/ }))
    await waitFor(() => expect(titles()).toHaveLength(20))
    expect(reads(h)).not.toContain('GET /api/work?state=stopped&limit=25&offset=25')
    expect(where()).toBe('/work?state=stopped')
  })

  it('a state that the page does not know is no filter', async () => {
    const h = await openWork(unfiltered, { entry: '/work?state=crashed' })
    await ready()
    expect(reads(h)).toEqual(['GET /api/work/count', 'GET /api/work?limit=25'])
  })
})

it('an older answer never replaces a newer one: page 2 that answers after the way back to page 1 is let go', async () => {
  let release: (rows: unknown[]) => void = () => {}
  const slow = new Promise<unknown[]>((resolve) => {
    release = resolve
  })
  await openWork({ ...unfiltered, 'GET /api/work?limit=25&offset=25': () => slow })
  await ready()
  next()
  await waitFor(() => expect(where()).toBe('/work?page=2'))
  fireEvent.click(within(pages()).getByRole('button', { name: 'The page before' }))
  await waitFor(() => expect(where()).toBe('/work'))
  release(slice(25, 50))
  await new Promise((r) => setTimeout(r, 50))
  expect(titles()[0]).toBe('Project 1')
  expect(pages().parentElement).toHaveTextContent('1 to 25 of 230')
})
