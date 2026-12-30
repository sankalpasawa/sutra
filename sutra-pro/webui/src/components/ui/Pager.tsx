import type { ReactElement } from 'react'
import type { PagedList } from '../../hooks/usePagedList'
import { IconButton } from './Button'

/** Which rows of a list are shown, and the way to the others. Nothing when they all fit. */
export function Pager({ list, label }: { list: PagedList; label: string }): ReactElement | null {
  if (list.total === null || list.pages <= 1) return null
  return (
    <nav className="k-row k-t13 k-m" style={{ gap: 6 }} aria-label={`${label} pages`}>
      <span className="k-gr k-num" aria-live="polite">
        {list.first} to {list.last} of {list.total.toLocaleString()}
      </span>
      <IconButton small icon="back" label="The page before" disabled={list.page <= 1} onClick={() => list.setPage(list.page - 1)} />
      <span className="k-num">
        {list.page} of {list.pages}
      </span>
      <IconButton small icon="right" label="The next page" disabled={list.page >= list.pages} onClick={() => list.setPage(list.page + 1)} />
    </nav>
  )
}
