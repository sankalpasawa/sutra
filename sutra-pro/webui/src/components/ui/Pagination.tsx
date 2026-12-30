import '../../styles/ui-pagination.css'
import { useEffect, useRef } from 'react'
import type { ReactElement, RefObject } from 'react'
import type { PagedList } from '../../hooks/usePagedList'

/** The pages to show as buttons, at most 7 slots: the first, the last, the current page and its neighbours, `'gap'` for a run
 *  of hidden pages. 40 pages at page 20 give `1 … 19 20 21 … 40`. */
export function pageWindow(current: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  if (current <= 4) return [1, 2, 3, 4, 5, 'gap', pages]
  if (current >= pages - 3) return [1, 'gap', pages - 4, pages - 3, pages - 2, pages - 1, pages]
  return [1, 'gap', current - 1, current, current + 1, 'gap', pages]
}

/** The nearest ancestor that scrolls (the pane that holds the list). */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

const n = (v: number): string => v.toLocaleString('en-US')

/** The one pager: `21–40 of 116`, `Prev 1 2 3 … 9 Next`, `Rows: 24`. Put it OUTSIDE the scrolling region it pages, and mark
 *  that list's heading `tabIndex={-1}` (pass its ref as `headingRef`, or give it `data-paged-heading` inside the pager's
 *  parent): after a page turn focus moves there and the pane scrolls to its top. While `busy` the old rows stay and the
 *  pager says so (`aria-busy`). Hidden while the list is loading or empty, and when it fits one page (unless several page
 *  sizes exist: then only the count and the size remain). */
export function Pagination({
  list,
  label,
  busy = false,
  headingRef,
  unit,
}: {
  list: PagedList
  /** What is listed, plural: "Templates". The nav is "Templates pages". */
  label: string
  busy?: boolean
  headingRef?: RefObject<HTMLElement | null>
  /** What the numbers count when it is not rows: a byte-range pager says "1–250,000 of 600,000 bytes". Omitted, the count is bare. */
  unit?: string
}): ReactElement | null {
  const root = useRef<HTMLDivElement>(null)
  const turned = useRef(false)
  const { page, pages, size, sizes, total } = list

  useEffect(() => {
    if (!turned.current) return
    turned.current = false
    const heading = headingRef?.current ?? root.current?.parentElement?.querySelector<HTMLElement>('[data-paged-heading]') ?? null
    if (!heading) return
    const pane = scrollParent(heading)
    if (pane) pane.scrollTop = 0
    heading.focus({ preventScroll: true })
  }, [page, headingRef])

  if (total === null || total === 0) return null
  const several = sizes.length > 1
  if (total <= size && !several) return null

  const go = (to: number): void => {
    if (to === page) return
    turned.current = true
    list.setPage(to)
  }

  return (
    <div ref={root} className="ui-pager" aria-busy={busy || undefined}>
      <span className="ui-pager-count" aria-live="polite">
        {n(list.first)}–{n(list.last)} of {n(total)}
        {unit ? ` ${unit}` : ''}
      </span>
      {pages > 1 && (
        <nav className="ui-pager-nav" aria-label={`${label} pages`}>
          <button type="button" className="ui-pager-btn" disabled={page <= 1} onClick={() => go(page - 1)}>
            Prev
          </button>
          {pageWindow(page, pages).map((p, i) =>
            p === 'gap' ? (
              <span key={`gap${i}`} className="ui-pager-gap" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className="ui-pager-btn ui-pager-num"
                aria-label={`Page ${p}`}
                aria-current={p === page ? 'page' : undefined}
                onClick={() => go(p)}
              >
                {n(p)}
              </button>
            ),
          )}
          <button type="button" className="ui-pager-btn" disabled={page >= pages} onClick={() => go(page + 1)}>
            Next
          </button>
        </nav>
      )}
      {several && (
        <label className="ui-pager-size">
          <span>Rows:</span>
          <select value={size} aria-label={`${label} per page`} onChange={(e) => list.setSize(Number(e.target.value))}>
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
