import { fireEvent, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Pager, pageWindow } from '../components/ui/Pager'
import { usePagedList } from '../hooks/usePagedList'
import type { PagedListOptions } from '../hooks/usePagedList'

/** The pager of every list. Text, ARIA, the 7-slot window, the hidden cases, focus and scroll after a turn. */

function Page({ opts, busy }: { opts: PagedListOptions; busy?: boolean }) {
  const list = usePagedList({ mode: 'url', ...opts })
  return (
    <div>
      <div data-testid="pane" style={{ overflowY: 'auto' }}>
        <h2 tabIndex={-1} data-paged-heading>
          Templates
        </h2>
        <p data-testid="rows">
          page {list.page} offset {list.offset}
        </p>
        <Pager list={list} label="Templates" busy={busy} />
      </div>
    </div>
  )
}

const mount = (entry: string, opts: PagedListOptions, busy?: boolean) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Page opts={opts} busy={busy} />
    </MemoryRouter>,
  )

const OPTS: PagedListOptions = { total: 116, defaultSize: 20, sizes: [20, 50] }
const nav = () => screen.getByRole('navigation', { name: 'Templates pages' })
const current = () => within(nav()).getByRole('button', { current: 'page' })

describe('Pager text and state', () => {
  it('says 21 to 40 of 116 on page 2 of size 20, and 101 to 116 of 116 on the last page', () => {
    mount('/library?page=2', OPTS)
    expect(screen.getByText('21 to 40 of 116')).toBeInTheDocument()
    fireEvent.click(within(nav()).getByRole('button', { name: 'Page 6' }))
    expect(screen.getByText('101 to 116 of 116')).toBeInTheDocument()
  })

  it('the count is a polite live region', () => {
    mount('/library', OPTS)
    expect(screen.getByText('1 to 20 of 116')).toHaveAttribute('aria-live', 'polite')
  })

  it('marks the current page with aria-current="page"', () => {
    mount('/library?page=3', OPTS)
    expect(current()).toHaveAttribute('aria-label', 'Page 3')
    expect(within(nav()).getAllByRole('button', { current: 'page' })).toHaveLength(1)
    expect(within(nav()).getByRole('button', { name: 'Page 2' })).not.toHaveAttribute('aria-current')
  })

  it('the arrows end at the first and the last page', () => {
    mount('/library', OPTS)
    expect(within(nav()).getByRole('button', { name: 'The page before' })).toBeDisabled()
    expect(within(nav()).getByRole('button', { name: 'The next page' })).toBeEnabled()
    fireEvent.click(within(nav()).getByRole('button', { name: 'Page 6' }))
    expect(within(nav()).getByRole('button', { name: 'The page before' })).toBeEnabled()
    expect(within(nav()).getByRole('button', { name: 'The next page' })).toBeDisabled()
  })

  it('the arrows turn the page', () => {
    mount('/library?page=2', OPTS)
    fireEvent.click(within(nav()).getByRole('button', { name: 'The next page' }))
    expect(screen.getByTestId('rows')).toHaveTextContent('page 3 offset 40')
    fireEvent.click(within(nav()).getByRole('button', { name: 'The page before' }))
    fireEvent.click(within(nav()).getByRole('button', { name: 'The page before' }))
    expect(screen.getByTestId('rows')).toHaveTextContent('page 1 offset 0')
  })

  it('writes the thousands separator into the count', () => {
    mount('/library', { total: 4321, defaultSize: 100, sizes: [100] })
    expect(screen.getByText('1 to 100 of 4,321')).toBeInTheDocument()
  })

  it('shows 40 pages as 1 … 19 20 21 … 40', () => {
    mount('/library?page=20', { total: 800, defaultSize: 20, sizes: [20, 50] })
    const slots = Array.from(nav().children).map((c) => c.textContent)
    expect(slots).toEqual(['', '1', '…', '19', '20', '21', '…', '40', ''])
  })

  it('pageWindow keeps to 7 slots at the start, the end and in the middle, and lists all of a short run', () => {
    expect(pageWindow(1, 40)).toEqual([1, 2, 3, 4, 5, 'gap', 40])
    expect(pageWindow(4, 40)).toEqual([1, 2, 3, 4, 5, 'gap', 40])
    expect(pageWindow(5, 40)).toEqual([1, 'gap', 4, 5, 6, 'gap', 40])
    expect(pageWindow(37, 40)).toEqual([1, 'gap', 36, 37, 38, 39, 40])
    expect(pageWindow(40, 40)).toEqual([1, 'gap', 36, 37, 38, 39, 40])
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(pageWindow(1, 1)).toEqual([1])
    for (let p = 1; p <= 40; p++) expect(pageWindow(p, 40)).toHaveLength(7)
  })

  it('the rows selector lists the sizes, changes the size and goes back to page 1', () => {
    mount('/library?page=3', OPTS)
    const rows = screen.getByRole('combobox', { name: 'Templates per page' })
    expect(within(rows).getAllByRole('option').map((o) => o.textContent)).toEqual(['20 rows', '50 rows'])
    fireEvent.change(rows, { target: { value: '50' } })
    expect(screen.getByText('1 to 50 of 116')).toBeInTheDocument()
    expect(rows).toHaveValue('50')
  })

  it('is busy while the next rows come: aria-busy on the pager, the old rows stay', () => {
    const view = mount('/library', OPTS, true)
    expect(document.querySelector('.ui-pager')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('rows')).toBeInTheDocument()
    view.rerender(
      <MemoryRouter initialEntries={['/library']}>
        <Page opts={OPTS} busy={false} />
      </MemoryRouter>,
    )
    expect(document.querySelector('.ui-pager')).not.toHaveAttribute('aria-busy')
  })
})

describe('Pager hidden cases', () => {
  it.each([[[20]], [[20, 50]]])('nothing when every row fits on the smallest page (sizes %s)', (sizes) => {
    mount('/library', { total: 15, defaultSize: 20, sizes })
    expect(document.querySelector('.ui-pager')).toBeNull()
  })

  it('a larger page that holds every row keeps the count and the way back to a smaller one', () => {
    mount('/library?size=50', { total: 30, defaultSize: 20, sizes: [20, 50] })
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.getByText('1 to 30 of 30')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Templates per page' })).toHaveValue('50')
  })

  it('nothing while the list is loading (null) or empty (0)', () => {
    const view = mount('/library', { ...OPTS, total: null })
    expect(document.querySelector('.ui-pager')).toBeNull()
    view.rerender(
      <MemoryRouter initialEntries={['/library']}>
        <Page opts={{ ...OPTS, total: 0 }} />
      </MemoryRouter>,
    )
    expect(document.querySelector('.ui-pager')).toBeNull()
  })
})

describe('Pager after a page turn', () => {
  it('moves focus to the list heading and scrolls the pane to the top', () => {
    mount('/library', OPTS)
    const pane = screen.getByTestId('pane')
    let top = 480
    Object.defineProperty(pane, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) })
    fireEvent.click(within(nav()).getByRole('button', { name: 'Page 2' }))
    expect(screen.getByRole('heading', { name: 'Templates' })).toHaveFocus()
    expect(top).toBe(0)
  })

  it('uses the heading ref when one is given', () => {
    const ref = createRef<HTMLHeadingElement>()
    function WithRef() {
      const list = usePagedList({ ...OPTS })
      return (
        <section>
          <h2 ref={ref} tabIndex={-1}>
            Elsewhere
          </h2>
          <ul>
            <li>row</li>
          </ul>
          <Pager list={list} label="Templates" headingRef={ref} />
        </section>
      )
    }
    render(<WithRef />)
    fireEvent.click(within(nav()).getByRole('button', { name: 'The next page' }))
    expect(screen.getByRole('heading', { name: 'Elsewhere' })).toHaveFocus()
  })

  it('does not steal focus when the page does not change (the current page clicked, then a size picked)', () => {
    mount('/library?page=2', OPTS)
    fireEvent.click(current())
    expect(screen.getByRole('heading', { name: 'Templates' })).not.toHaveFocus()
    fireEvent.change(screen.getByRole('combobox', { name: 'Templates per page' }), { target: { value: '50' } })
    expect(screen.getByRole('heading', { name: 'Templates' })).not.toHaveFocus()
  })
})

describe('Pager unit: a byte-range pager says what it counts', () => {
  function Bytes({ unit }: { unit?: string }) {
    const list = usePagedList({ total: 600000, defaultSize: 250000, mode: 'state' })
    return <Pager list={list} label="Result" unit={unit} />
  }

  it('writes the unit after the total, and keeps the count bare without one', () => {
    const view = render(<Bytes unit="bytes" />)
    expect(screen.getByText('1 to 250,000 of 600,000 bytes')).toHaveAttribute('aria-live', 'polite')
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByText('500,001 to 600,000 of 600,000 bytes')).toBeInTheDocument()
    view.unmount()
    render(<Bytes />)
    expect(screen.getByText('1 to 250,000 of 600,000')).toBeInTheDocument()
  })
})
