import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { VaultScreen } from '../screens/VaultScreen'
import { errorEnvelope, jsonResponse, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, REPORT_PATH, TREE, enc } from '../test/fixtures/vault'

/** The vault search box: server-paged, exact URLs (D537). */

vi.mock('../three/GraphView', () => ({ GraphView: () => <div aria-label="graph" /> }))

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

const TREE_URL = 'GET /api/vault/tree'
const searchKey = (q: string, offset: number, limit: number): string => `GET /api/vault/search?q=${enc(q)}&offset=${offset}&limit=${limit}`
const WAIT = { timeout: 3000 }

/** `count` hits starting at `from`; `total` is the whole number the server reports. */
function page(q: string, from: number, count: number, total: number): object {
  return {
    query: q,
    documents: Array.from({ length: count }, (_, i) => ({
      path: `departments/web/runs/r1/hit-${from + i}.md`,
      title: `Hit ${from + i}`,
      label: `Hit ${from + i}`,
      filing: { department: 'Web', run: 'Build it' },
      snippet: `the ${q} text of hit ${from + i}`,
    })),
    records: [],
    counts: { documents: total, records: 0 },
    truncated: from - 1 + count < total,
  }
}

function Where(): JSX.Element {
  return <output data-testid="where">{useLocation().search}</output>
}
function mount(url = '/vault'): void {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/vault"
          element={
            <>
              <VaultScreen />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}
const box = (): HTMLInputElement => screen.getByRole('searchbox', { name: 'Search the vault' }) as HTMLInputElement
const type = (v: string): void => {
  fireEvent.change(box(), { target: { value: v } })
}
const calls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const hits = (): string[] => [...document.querySelectorAll('.vhit-title')].map((e) => e.textContent ?? '')

describe('the vault search box', () => {
  it('searches 300 ms after typing: exact URL, a page of 20, "1–20 of 45", and Next asks the next offset', async () => {
    const t: RouteTable = {
      [TREE_URL]: TREE,
      [searchKey('report', 0, 20)]: page('report', 1, 20, 45),
      [searchKey('report', 20, 20)]: page('report', 21, 20, 45),
    }
    h = routeFetch(t)
    mount()
    await screen.findByRole('tree')

    // the debounce is exactly 300 ms, counted from the LAST keystroke: nothing at 299 ms, one read at 300 ms
    vi.useFakeTimers()
    try {
      type('rep')
      act(() => {
        vi.advanceTimersByTime(200)
      })
      type('report') // another keystroke starts the wait again
      act(() => {
        vi.advanceTimersByTime(299)
      })
      expect(calls()).toEqual([TREE_URL])
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(calls()).toEqual([TREE_URL, searchKey('report', 0, 20)]) // at 300 ms exactly, one read, for the last text only
    } finally {
      vi.useRealTimers()
    }
    await screen.findByText('1–20 of 45', undefined, WAIT)
    expect(calls()).toEqual([TREE_URL, searchKey('report', 0, 20)])
    expect(hits()).toHaveLength(20)
    expect(hits()[0]).toBe('Hit 1')
    expect(screen.getByText('the report text of hit 1')).toBeInTheDocument()
    expect(screen.getAllByText('Web / Build it')).toHaveLength(20)
    expect(screen.queryByRole('tree')).toBeNull() // the results replace the tree while the box holds text

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('21–40 of 45', undefined, WAIT)
    expect(calls().at(-1)).toBe(searchKey('report', 20, 20))
    expect(hits()[0]).toBe('Hit 21')
  })

  it('changing the page size asks the first page of the new size', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [searchKey('report', 0, 20)]: page('report', 1, 20, 45), [searchKey('report', 0, 50)]: page('report', 1, 45, 45) })
    mount()
    await screen.findByRole('tree')
    type('report')
    await screen.findByText('1–20 of 45', undefined, WAIT)

    fireEvent.change(screen.getByRole('combobox', { name: 'Search results per page' }), { target: { value: '50' } })
    await screen.findByText('1–45 of 45', undefined, WAIT)
    expect(calls().at(-1)).toBe(searchKey('report', 0, 50))
  })

  it('a new text from page 2 asks for its own page 1 and never for its page 2', async () => {
    h = routeFetch({
      [TREE_URL]: TREE,
      [searchKey('report', 0, 20)]: page('report', 1, 20, 45),
      [searchKey('report', 20, 20)]: page('report', 21, 20, 45),
      [searchKey('plan', 0, 20)]: page('plan', 1, 3, 3),
    })
    mount()
    await screen.findByRole('tree')
    type('report')
    await screen.findByText('1–20 of 45', undefined, WAIT)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('21–40 of 45', undefined, WAIT)

    type('plan')
    await waitFor(() => expect(hits()).toEqual(['Hit 1', 'Hit 2', 'Hit 3']), WAIT)
    expect(calls().filter((c) => c.includes('q=plan'))).toEqual([searchKey('plan', 0, 20)])
    expect(h.unmatched()).toEqual([])
  })

  it('a result opens its note (?note=) and the tree it replaced has that note\'s ancestors open when the box is cleared', async () => {
    h = routeFetch({
      [TREE_URL]: TREE,
      [searchKey('report', 0, 20)]: { ...(page('report', 1, 1, 1) as object), documents: [{ path: REPORT_PATH, title: 'J2 run report', label: 'J2 run report', filing: { department: 'Web', run: 'Build it' }, snippet: 'a report' }] },
      [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC,
      [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: REPORT_LINKS,
      [`GET /api/vault/graph?scope=local&path=${enc(REPORT_PATH)}`]: REPORT_GRAPH,
    })
    mount()
    await screen.findByRole('tree')
    type('report')
    fireEvent.click(await screen.findByRole('button', { name: /J2 run report/ }, WAIT))
    await screen.findByRole('heading', { level: 1, name: 'J2 run report' })
    expect(screen.getByTestId('where').textContent).toBe(`?note=${enc(REPORT_PATH)}`)

    type('')
    const tree = await screen.findByRole('tree')
    const open = within(tree)
      .getAllByRole('treeitem')
      .filter((el) => el.getAttribute('aria-expanded') === 'true')
      .map((el) => el.getAttribute('data-node'))
    expect(open).toEqual(['d:web', 'r:web/r1'])
    expect(tree.querySelector(`[data-node="${REPORT_PATH}"]`)!.getAttribute('aria-current')).toBe('true')
  })

  it('no match says so, in words, with the text searched', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [searchKey('zzz', 0, 20)]: { query: 'zzz', documents: [], records: [], counts: {}, truncated: false } })
    mount()
    await screen.findByRole('tree')
    type('zzz')
    expect(await screen.findByText('No notes match “zzz”.', undefined, WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('clearing the box restores the tree, as it was, and asks for nothing more; a box of spaces never searches', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [searchKey('report', 0, 20)]: page('report', 1, 2, 2) })
    mount()
    await screen.findByRole('tree')
    fireEvent.click(document.querySelector('[data-node="d:ops"]')!)
    type('   ')
    await new Promise((r) => setTimeout(r, 400))
    expect(calls()).toEqual([TREE_URL])
    expect(screen.getByRole('tree')).toBeInTheDocument()

    type('report')
    await screen.findByText('Hit 1', undefined, WAIT)
    type('')
    const tree = await screen.findByRole('tree')
    expect(tree.querySelector('[data-node="d:ops"]')!.getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByText('Hit 1')).toBeNull()
    await new Promise((r) => setTimeout(r, 400))
    expect(calls()).toEqual([TREE_URL, searchKey('report', 0, 20)])
  })

  it('Escape clears the box', async () => {
    h = routeFetch({ [TREE_URL]: TREE })
    mount()
    await screen.findByRole('tree')
    type('abc')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(box().value).toBe('')
    expect(screen.getByRole('tree')).toBeInTheDocument()
  })

  it('a slow answer to an older text never replaces the answer to the newer one', async () => {
    const release: Record<string, () => void> = {}
    const later = (q: string, body: object) => (): Promise<Response> =>
      new Promise((resolve) => {
        release[q] = () => resolve(jsonResponse(body))
      })
    h = routeFetch({
      [TREE_URL]: TREE,
      [searchKey('rep', 0, 20)]: later('rep', page('rep', 1, 2, 2)),
      [searchKey('report', 0, 20)]: later('report', { ...(page('report', 1, 1, 1) as object), documents: [{ path: 'x.md', title: 'Newest', label: 'Newest', filing: {}, snippet: '' }] }),
    })
    mount()
    await screen.findByRole('tree')
    type('rep')
    await waitFor(() => expect(release.rep).toBeDefined(), WAIT)
    type('report')
    await waitFor(() => expect(release.report).toBeDefined(), WAIT)

    release.report()
    await screen.findByText('Newest')
    release.rep()
    await new Promise((r) => setTimeout(r, 50))
    expect(hits()).toEqual(['Newest'])
  })

  it('the box holds at most 300 characters, and a longer text is cut to 300 before it is asked', async () => {
    const long = 'a'.repeat(300)
    h = routeFetch({ [TREE_URL]: TREE, [searchKey(long, 0, 20)]: page(long, 1, 2, 2) })
    mount()
    await screen.findByRole('tree')
    expect(box().maxLength).toBe(300)
    type(`${long}bbbb`) // what a paste past the cap would give if the browser did not cut it
    await screen.findByText('1–2 of 2', undefined, WAIT)
    expect(calls()).toEqual([TREE_URL, searchKey(long, 0, 20)])
    expect(screen.queryByText('Searching…')).toBeNull()
  })

  it('a refused text (422) is never shown as "The request was refused"', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [searchKey('odd', 0, 20)]: () => errorEnvelope(422, 'validation', 'The request was refused') })
    mount()
    await screen.findByRole('tree')
    type('odd')
    const alert = await screen.findByRole('alert', undefined, WAIT)
    expect(alert).toHaveTextContent('That text cannot be searched. Try fewer or different words.')
    expect(alert).not.toHaveTextContent('The request was refused')
  })

  it('a failed search says why', async () => {
    h = routeFetch({ [TREE_URL]: TREE, [searchKey('boom', 0, 20)]: () => errorEnvelope(500, 'internal', 'the index is rebuilding') })
    mount()
    await screen.findByRole('tree')
    type('boom')
    expect(await screen.findByRole('alert', undefined, WAIT)).toHaveTextContent('the index is rebuilding')
  })
})
