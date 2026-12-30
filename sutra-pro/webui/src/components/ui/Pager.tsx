import '../../styles/ui-pager.css'
import { useEffect, useRef } from 'react'
import type { ReactElement, RefObject } from 'react'
import type { PagedList } from '../../hooks/usePagedList'
import { IconButton } from './Button'
import { Select } from './controls'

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

/** Which rows of a list are shown, and the way to the others: `21 to 40 of 116`, `‹ 1 2 3 … 9 ›`, and the rows on a page where the list has several
 *  sizes. Nothing when they all fit. After a page turn the focus goes to the heading of the list (`headingRef`, or what is marked `data-paged-heading`
 *  beside the pager; it needs `tabIndex={-1}`) and its pane scrolls to the top. While `busy` the old rows stay and the pager says so. */
export function Pager({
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
  /** What the numbers count when it is not rows: "1 to 250,000 of 600,000 bytes". */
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

  if (total === null || total <= Math.min(size, ...sizes)) return null
  const go = (to: number): void => {
    if (to === page) return
    turned.current = true
    list.setPage(to)
  }

  return (
    <div ref={root} className="ui-pager" aria-busy={busy || undefined}>
      <span className="ui-pager-count" aria-live="polite">
        {n(list.first)} to {n(list.last)} of {n(total)}
        {unit ? ` ${unit}` : ''}
      </span>
      {pages > 1 && (
        <nav aria-label={`${label} pages`}>
          <IconButton small icon="back" label="The page before" disabled={page <= 1} onClick={() => go(page - 1)} />
          {pageWindow(page, pages).map((p, i) =>
            p === 'gap' ? (
              <span key={`gap${i}`} aria-hidden="true">
                …
              </span>
            ) : (
              <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)}>
                {n(p)}
              </button>
            ),
          )}
          <IconButton small icon="right" label="The next page" disabled={page >= pages} onClick={() => go(page + 1)} />
        </nav>
      )}
      {sizes.length > 1 && <Select small label={`${label} per page`} options={sizes.map((s) => ({ value: String(s), label: `${s} rows` }))} value={String(size)} onChange={(s) => list.setSize(Number(s))} />}
    </div>
  )
}
