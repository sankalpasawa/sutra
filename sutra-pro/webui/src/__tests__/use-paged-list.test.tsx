import { act, render } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { pageSlice, useRequestSequence, usePagedList } from '../hooks/usePagedList'
import type { PagedList, PagedListOptions } from '../hooks/usePagedList'

/** usePagedList: one paging model. URL mode (the address fully decides the list) and state mode (it does not), the address
 *  rules (omit page 1 and the default size, stable order, push on a turn, replace on a fix), and the stale-answer guard. */

interface Seen {
  list: PagedList
  search: string
  pathname: string
  type: string
  back: () => void
}
let seen: Seen

function Harness({ opts }: { opts: PagedListOptions }) {
  const list = usePagedList(opts)
  const loc = useLocation()
  const type = useNavigationType()
  const navigate = useNavigate()
  seen = { list, search: loc.search, pathname: loc.pathname, type, back: () => navigate(-1) }
  return null
}

function mount(entries: string[], opts: PagedListOptions, index = entries.length - 1) {
  const ui = (o: PagedListOptions) => (
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Harness opts={o} />
    </MemoryRouter>
  )
  const view = render(ui(opts))
  return { rerender: (o: PagedListOptions) => view.rerender(ui(o)), unmount: view.unmount }
}

const LIB: PagedListOptions = { total: 116, mode: 'url', defaultSize: 24, sizes: [12, 24, 48] }

describe('usePagedList in the address (mode url)', () => {
  it('reads the page and the size from the address: page 2, size 48, offset 48', () => {
    mount(['/library?tab=templates&page=2&size=48'], LIB)
    expect(seen.list).toMatchObject({ page: 2, size: 48, offset: 48, limit: 48, pages: 3, total: 116 })
    expect(seen.search).toBe('?tab=templates&page=2&size=48') // nothing to fix, nothing rewritten
  })

  it('no page and no size in the address means page 1 and the default size', () => {
    mount(['/library?tab=templates'], LIB)
    expect(seen.list).toMatchObject({ page: 1, size: 24, offset: 0, pages: 5 })
  })

  it('a deep link on the first mount keeps its page, and a change of resetOn AFTER the mount drops it (replace)', () => {
    const o = (resetOn: unknown[]): PagedListOptions => ({ ...LIB, total: 200, resetOn })
    const m = mount(['/a', '/library?tab=templates&page=3'], o(['x']))
    expect(seen.list.page).toBe(3)
    expect(seen.search).toBe('?tab=templates&page=3')
    expect(seen.type).toBe('POP') // nothing navigated on mount
    m.rerender(o(['x'])) // the same values again: still page 3
    expect(seen.list.page).toBe(3)
    m.rerender(o(['y']))
    expect(seen.list.page).toBe(1)
    expect(seen.search).toBe('?tab=templates')
    expect(seen.type).toBe('REPLACE')
    act(() => seen.back()) // replaced, so Back leaves the list
    expect(seen.pathname).toBe('/a')
  })

  it('turning a page PUSHES history', () => {
    mount(['/a', '/library?tab=templates'], LIB)
    act(() => seen.list.setPage(3))
    expect(seen.type).toBe('PUSH')
    expect(seen.search).toBe('?tab=templates&page=3')
    expect(seen.list.page).toBe(3)
    act(() => seen.back())
    expect(seen.pathname).toBe('/library')
    expect(seen.search).toBe('?tab=templates')
  })

  it('setPage(1) removes the page param and leaves the other params in place', () => {
    mount(['/library?tab=templates&page=2&size=48'], LIB)
    act(() => seen.list.setPage(1))
    expect(seen.search).toBe('?tab=templates&size=48')
    expect(seen.list.page).toBe(1)
  })

  it('the default size is never written to the address', () => {
    mount(['/library?tab=templates&page=2&size=48'], LIB)
    act(() => seen.list.setSize(24))
    expect(seen.search).toBe('?tab=templates')
    expect(seen.list).toMatchObject({ page: 1, size: 24 })
  })

  it('changing the size goes back to page 1 and writes the size', () => {
    mount(['/library?tab=templates&page=3'], LIB)
    act(() => seen.list.setSize(12))
    expect(seen.search).toBe('?tab=templates&size=12')
    expect(seen.list).toMatchObject({ page: 1, size: 12, pages: 10 })
  })

  it('keeps the params in a stable order: tab, team, q, origin, tag, status, then page, size', () => {
    mount(['/library?size=48&page=2&status=open&tag=t&origin=o&q=hello&team=eng&tab=templates&zzz=1'], LIB)
    act(() => seen.list.setPage(3))
    expect(seen.search).toBe('?tab=templates&team=eng&q=hello&origin=o&tag=t&status=open&zzz=1&page=3&size=48')
  })

  it('a prefix keeps two pagers of one address apart (<prefix>Page, <prefix>Size)', () => {
    mount(['/library?tab=skills&templatesPage=4'], { ...LIB, prefix: 'skills', total: 30, sizes: [12, 24], defaultSize: 12 })
    expect(seen.list.page).toBe(1) // its own keys are absent; the other pager's key is not its business
    act(() => seen.list.setPage(2))
    expect(seen.search).toBe('?tab=skills&templatesPage=4&skillsPage=2')
    act(() => seen.list.setSize(24))
    expect(seen.search).toBe('?tab=skills&templatesPage=4&skillsSize=24')
  })

  it.each([
    ['abc', '', 1],
    ['0', '', 1],
    ['-3', '', 1],
    ['999', '&page=5', 5],
  ])('page=%s is replaced by the nearest good page once the total is known', (bad, fixed, page) => {
    mount(['/a', `/library?tab=t&page=${bad}`], LIB)
    expect(seen.list.page).toBe(page)
    expect(seen.search).toBe(`?tab=t${fixed}`)
    expect(seen.type).toBe('REPLACE')
    act(() => seen.back())
    expect(seen.pathname).toBe('/a') // replaced, not pushed: Back does not walk through the bad address
  })

  it('does not clamp while the total is unknown (null), and clamps when it arrives', () => {
    const m = mount(['/a', '/library?tab=t&page=999'], { ...LIB, total: null })
    expect(seen.list.page).toBe(999)
    expect(seen.search).toBe('?tab=t&page=999')
    expect(seen.type).toBe('POP')
    m.rerender(LIB)
    expect(seen.list.page).toBe(5)
    expect(seen.search).toBe('?tab=t&page=5')
    expect(seen.type).toBe('REPLACE')
  })

  it('leaves a bad page in the address while the total is unknown (null), and replaces it when the total arrives', () => {
    const m = mount(['/a', '/library?tab=t&page=abc'], { ...LIB, total: null })
    expect(seen.list.page).toBe(1)
    expect(seen.search).toBe('?tab=t&page=abc')
    expect(seen.type).toBe('POP')
    m.rerender(LIB)
    expect(seen.search).toBe('?tab=t')
    expect(seen.type).toBe('REPLACE')
  })

  it('a page that disappears (the list got shorter) is replaced by the last one', () => {
    const m = mount(['/library?page=5'], LIB)
    expect(seen.list.page).toBe(5)
    m.rerender({ ...LIB, total: 30 })
    expect(seen.list.page).toBe(2)
    expect(seen.search).toBe('?page=2')
  })

  it('an empty list is page 1 of 1 whatever the address says', () => {
    mount(['/library?page=4'], { ...LIB, total: 0 })
    expect(seen.list).toMatchObject({ page: 1, pages: 1, first: 0, last: 0, offset: 0 })
    expect(seen.search).toBe('')
  })

  it('a size that is not in sizes becomes the default', () => {
    mount(['/library?tab=t&size=7'], LIB)
    expect(seen.list.size).toBe(24)
    expect(seen.search).toBe('?tab=t')
  })

  it('setSize ignores a size that is not offered; setPage stays inside 1..pages', () => {
    mount(['/library?tab=t&page=2'], LIB)
    act(() => seen.list.setSize(7))
    expect(seen.search).toBe('?tab=t&page=2')
    act(() => seen.list.setPage(99))
    expect(seen.list.page).toBe(5)
    act(() => seen.list.setPage(-4))
    expect(seen.list.page).toBe(1)
    act(() => seen.list.setPage(Number.NaN))
    expect(seen.list.page).toBe(1)
  })

  it('first and last of the shown rows: 21–40 of 116, and the short last page 101–116 of 116', () => {
    const o: PagedListOptions = { total: 116, mode: 'url', defaultSize: 20, sizes: [20, 50] }
    mount(['/library?page=2'], o)
    expect(seen.list).toMatchObject({ first: 21, last: 40, offset: 20 })
    act(() => seen.list.setPage(6))
    expect(seen.list).toMatchObject({ first: 101, last: 116, pages: 6 })
  })
})

describe('usePagedList in state (mode state): no router needed', () => {
  function StateProbe({ opts }: { opts: PagedListOptions }) {
    seen = { list: usePagedList(opts), search: '', pathname: '', type: '', back: () => undefined }
    return null
  }

  it('pages, resizes and resets on resetOn without touching an address', () => {
    const o = (resetOn: unknown[]): PagedListOptions => ({ total: 116, defaultSize: 25, sizes: [25, 50, 100], resetOn })
    const view = render(<StateProbe opts={o(['a'])} />)
    expect(seen.list).toMatchObject({ page: 1, size: 25, pages: 5 })
    act(() => seen.list.setPage(3))
    expect(seen.list).toMatchObject({ page: 3, offset: 50, first: 51, last: 75 })
    act(() => seen.list.setSize(50))
    expect(seen.list).toMatchObject({ page: 1, size: 50, pages: 3 })
    act(() => seen.list.setPage(2))
    view.rerender(<StateProbe opts={o(['a'])} />)
    expect(seen.list.page).toBe(2)
    view.rerender(<StateProbe opts={o(['b'])} />)
    expect(seen.list.page).toBe(1)
  })

  it('a list that gets shorter shows its last page', () => {
    const view = render(<StateProbe opts={{ total: 100, defaultSize: 10 }} />)
    act(() => seen.list.setPage(10))
    view.rerender(<StateProbe opts={{ total: 35, defaultSize: 10 }} />)
    expect(seen.list.page).toBe(4)
  })

  it('a page past the end is replaced by the last page for good: the list regrowing never revives the old page', () => {
    // 49 rows, 24 a page: three pages. The person is on page 3.
    const view = render(<StateProbe opts={{ total: 49, defaultSize: 24 }} />)
    act(() => seen.list.setPage(3))
    expect(seen.list).toMatchObject({ page: 3, pages: 3, offset: 48 })
    view.rerender(<StateProbe opts={{ total: 48, defaultSize: 24 }} />) // one row goes away
    expect(seen.list).toMatchObject({ page: 2, pages: 2, offset: 24 })
    view.rerender(<StateProbe opts={{ total: 49, defaultSize: 24 }} />) // a new row arrives; the person did nothing
    expect(seen.list).toMatchObject({ page: 2, pages: 3, offset: 24 })
  })
})

describe('usePagedList startAt: a list that opens on its last page (a log is read from its end)', () => {
  function StateProbe({ opts }: { opts: PagedListOptions }) {
    seen = { list: usePagedList(opts), search: '', pathname: '', type: '', back: () => undefined }
    return null
  }

  it('opens on the last page when the total is known at the first render, and Prev walks back', () => {
    render(<StateProbe opts={{ total: 600000, defaultSize: 250000, startAt: 'last' }} />)
    expect(seen.list).toMatchObject({ page: 3, pages: 3, offset: 500000 })
    act(() => seen.list.setPage(2))
    expect(seen.list.page).toBe(2)
    act(() => seen.list.setPage(1))
    expect(seen.list.page).toBe(1)
  })

  it('opens on page 1 when the total is not known yet, and ignores startAt after the first render', () => {
    const view = render(<StateProbe opts={{ total: null, defaultSize: 10, startAt: 'last' }} />)
    view.rerender(<StateProbe opts={{ total: 95, defaultSize: 10, startAt: 'last' }} />)
    expect(seen.list).toMatchObject({ page: 1, pages: 10 })
  })

  it('without startAt a list opens on page 1', () => {
    render(<StateProbe opts={{ total: 600000, defaultSize: 250000 }} />)
    expect(seen.list.page).toBe(1)
  })

  it('a list of one page opens on page 1', () => {
    render(<StateProbe opts={{ total: 40, defaultSize: 250000, startAt: 'last' }} />)
    expect(seen.list).toMatchObject({ page: 1, pages: 1 })
  })
})

describe('pageSlice', () => {
  const rows = Array.from({ length: 7 }, (_, i) => i + 1)
  it('cuts the first page, a short last page and an empty list', () => {
    expect(pageSlice(rows, { offset: 0, limit: 3 })).toEqual([1, 2, 3])
    expect(pageSlice(rows, { offset: 3, limit: 3 })).toEqual([4, 5, 6])
    expect(pageSlice(rows, { offset: 6, limit: 3 })).toEqual([7])
    expect(pageSlice([], { offset: 0, limit: 3 })).toEqual([])
    expect(pageSlice(rows, { offset: 9, limit: 3 })).toEqual([])
  })
})

describe('useRequestSequence: a slower answer to an older request is ignored', () => {
  it('only the newest request may apply its answer, and none after the component is gone', async () => {
    let begin: () => () => boolean = () => () => false
    const applied: string[] = []
    function Fetcher() {
      begin = useRequestSequence().begin
      return null
    }
    const view = render(<Fetcher />)
    const answers: Record<string, (v: string) => void> = {}
    const ask = (name: string): Promise<void> => {
      const current = begin()
      return new Promise<string>((res) => (answers[name] = res)).then((v) => {
        if (current()) applied.push(v)
      })
    }
    const p1 = ask('page2')
    const p2 = ask('page3')
    answers.page3('rows of page 3') // the newer answer comes first
    answers.page2('rows of page 2') // the older one is slow
    await Promise.all([p1, p2])
    expect(applied).toEqual(['rows of page 3'])

    const p3 = ask('page4')
    view.unmount()
    answers.page4('rows of page 4')
    await p3
    expect(applied).toEqual(['rows of page 3'])
  })
})
