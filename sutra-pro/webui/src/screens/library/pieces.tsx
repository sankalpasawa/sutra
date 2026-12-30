import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { IconButton } from '../../components/ui/Button'
import { FindBox, Meter } from '../../components/ui/controls'
import type { PagedList } from '../../hooks/usePagedList'
import { SEARCH_DELAY_MS, SEARCH_MAX, addressOf, libraryParams } from './libraryParams'
import type { LibraryAddress } from './libraryParams'

/** The address of the Library, and how to change a part of it. A change of what is listed starts at page 1. */
export function useLibraryAddress(): { address: LibraryAddress; to: (part: Partial<LibraryAddress>, replace?: boolean) => void; open: (part: Partial<LibraryAddress>) => void } {
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  latest.current = params
  const to = useCallback((part: Partial<LibraryAddress>, replace = false) => setParams(libraryParams({ ...addressOf(latest.current), ...part }), { replace }), [setParams])
  /** Opens or closes what stands beside the list; the page of the list stays. */
  const open = useCallback(
    (part: Partial<LibraryAddress>) => {
      const next = libraryParams({ ...addressOf(latest.current), family: undefined, read: undefined, ...part })
      const page = latest.current.get('page')
      if (page) next.set('page', page)
      setParams(next)
    },
    [setParams],
  )
  return { address: addressOf(params), to, open }
}

/** The search of a shelf. It shows what you type at once and asks the server when you pause; Back puts the older words in the box again. */
export function Find({ label, value, width, onCommit }: { label: string; value: string; width?: number; onCommit: (q: string) => void }): ReactElement {
  const [text, setText] = useState(value)
  useEffect(() => setText((now) => (now.trim() === value ? now : value)), [value])
  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onCommit(text.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text, value, onCommit])
  return <FindBox label={label} value={text} onChange={setText} maxLength={SEARCH_MAX} width={width} />
}

/** Which rows are shown, and the way to the others. Nothing when they all fit. */
export function Pager({ list, label }: { list: PagedList; label: string }): ReactElement | null {
  if (list.total === null || list.pages <= 1) return null
  return (
    <nav className="k-row lb-pager" aria-label={`${label} pages`}>
      <span className="k-gr" aria-live="polite">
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

/** How many of them passed: a bar and the numbers; `none` when there is nothing to count. */
export const Passed = ({ passed, of, none = 'not used yet' }: { passed: number; of: number; none?: string }): ReactElement =>
  of === 0 ? (
    <span className="k-t13 k-m">{none}</span>
  ) : (
    <span className="k-row lb-passed">
      <Meter value={passed} total={of} tone={passed === of ? 'ok' : undefined} width={56} label={`${passed} of ${of} passed`} />
      <span className="k-num k-t13 k-m">
        {passed} of {of}
      </span>
    </span>
  )

/** A part of a panel: its name, how many, and what is in it. */
export const Part = ({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }): ReactElement => (
  <section className="k-col lb-part">
    <div className="k-row">
      <h3 className="k-t13 k-b6 k-gr">{title}</h3>
      {end !== undefined && <span className="k-num k-t12 k-m">{end}</span>}
    </div>
    {children}
  </section>
)

/** The words of a cell on one line. */
export const Line = ({ children, soft }: { children: ReactNode; soft?: boolean }): ReactElement => (
  <span className={`k-ell lb-line${soft ? ' k-f2' : ''}`} title={typeof children === 'string' ? children : undefined}>
    {children}
  </span>
)

/** A workflow or a run by its name: a link where this computer still lists the run, plain words where it does not. */
export const RunLink = ({ to, children }: { to: string | null; children: ReactNode }): ReactElement =>
  to ? (
    <Link className="k-lk k-gr k-ell" to={to}>
      {children}
    </Link>
  ) : (
    <span className="k-gr k-ell" title="This computer no longer lists the run">
      {children}
    </span>
  )
