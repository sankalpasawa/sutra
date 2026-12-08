import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

/** One paging model for every list in the app: a numbered pager instead of "show more" or endless scrolling.
 *
 *  `mode: 'url'` keeps the page and the size in the address (`page`, `size`; with a `prefix` they are `<prefix>Page` and
 *  `<prefix>Size`) and is ONLY for a list whose every input (tab, filter, search) is in the address too, so a link or a
 *  reload shows the same rows. Every other list uses `mode: 'state'`. The mode is read once, at the first render.
 *
 *  Address rules: page 1 and the default size are omitted; the params go last, after `tab, team, q, origin, tag, status`;
 *  turning a page or the size PUSHES history, a bad value (`abc`, `0`, `-3`, past the last page, an unknown size) is
 *  replaced by the nearest good one once `total` is known (`replace`, so Back does not walk through it), and a change of
 *  `resetOn` AFTER the first render drops the page (`replace`). `total: null` means "still loading": no clamping.
 *
 *  A page past the last page is replaced by the last page in BOTH modes (in `state` mode the stored page is corrected too, so
 *  a list that regrows does not jump back to the page the person once asked for).
 *
 *  `total` must be the count of the rows the CURRENT filter lists: a list that is counted by the server passes `null` until the
 *  answer for this filter has arrived (never the previous filter's total), or Back from one filter to another would clamp the
 *  restored page against the other filter's smaller total and rewrite the address. */

export interface PagedList {
  /** 1-based. */
  page: number
  size: number
  pages: number
  /** Index of the first row of this page (0-based): `slice(offset, offset + limit)`, or `?offset=&limit=` of a query. */
  offset: number
  limit: number
  /** 1-based number of the first and last row shown, for "21–40 of 116". `first` is 0 when the list is empty. */
  first: number
  last: number
  total: number | null
  sizes: readonly number[]
  setPage: (n: number) => void
  setSize: (n: number) => void
}

export interface PagedListOptions {
  /** Rows in the whole list; `null` while it is still loading. */
  total: number | null
  defaultSize?: number
  /** The page sizes the user may pick; the default size when omitted. */
  sizes?: readonly number[]
  mode?: 'url' | 'state'
  prefix?: string
  /** Values that decide WHICH rows are listed (a search text, a filter): when one changes after the first render the list returns to page 1. */
  resetOn?: readonly unknown[]
  /** `'last'`: the list OPENS on its last page (a log is read from its end). Read once, at the first render; state mode only; it needs `total` to be
   *  known then (else the list opens on page 1). Turning to another page afterwards works as usual. */
  startAt?: 'last'
}

export const DEFAULT_PAGE_SIZE = 24

/** The params that come before the pager's own, in this order (the order of a list's address stays stable). */
const LEAD = ['tab', 'team', 'q', 'origin', 'tag', 'status'] as const

const names = (prefix: string | undefined): { page: string; size: string } =>
  prefix ? { page: `${prefix}Page`, size: `${prefix}Size` } : { page: 'page', size: 'size' }

/** The address params with the pager's two keys set (or removed) and put last; `LEAD` first, then everything else as it was. */
export function withPaging(
  from: URLSearchParams,
  prefix: string | undefined,
  next: { page: number; size: number },
  defaultSize: number,
): URLSearchParams {
  const key = names(prefix)
  const rest = new URLSearchParams()
  for (const k of LEAD) for (const v of from.getAll(k)) rest.append(k, v)
  for (const [k, v] of from.entries()) {
    if ((LEAD as readonly string[]).includes(k) || k === key.page || k === key.size) continue
    rest.append(k, v)
  }
  if (next.page > 1) rest.set(key.page, String(next.page))
  if (next.size !== defaultSize) rest.set(key.size, String(next.size))
  return rest
}

const positive = (raw: string | null): number | null => {
  if (raw === null || !/^\d+$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 1 ? n : null
}

interface Store {
  rawPage: string | null
  rawSize: string | null
  commit: (next: { page: number; size: number }, replace: boolean) => void
}

/** The page and size live in the address. */
function useUrlStore(prefix: string | undefined, defaultSize: number): Store {
  const [params, setParams] = useSearchParams()
  const key = names(prefix)
  const latest = useRef(params)
  latest.current = params
  const setter = useRef(setParams)
  setter.current = setParams
  const commit = useCallback(
    (next: { page: number; size: number }, replace: boolean): void => {
      const built = withPaging(latest.current, prefix, next, defaultSize)
      latest.current = built // a second write in the same pass builds on this one
      setter.current(built, { replace })
    },
    [prefix, defaultSize],
  )
  return { rawPage: params.get(key.page), rawSize: params.get(key.size), commit }
}

/** The page and size live in the component; `first` is the page it opens on (1 unless the list says `startAt: 'last'`). */
function useStateStore(first: number): Store {
  const [raw, setRaw] = useState<{ page: string | null; size: string | null }>(() => ({ page: first > 1 ? String(first) : null, size: null }))
  const commit = useCallback((next: { page: number; size: number }): void => {
    setRaw({ page: next.page > 1 ? String(next.page) : null, size: String(next.size) })
  }, [])
  return { rawPage: raw.page, rawSize: raw.size, commit }
}

const sameValues = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((v, i) => Object.is(v, b[i]))

export function usePagedList(opts: PagedListOptions): PagedList {
  const { total, defaultSize = DEFAULT_PAGE_SIZE, prefix, resetOn } = opts
  const modeAtMount = useRef(opts.mode ?? 'state')
  const url = modeAtMount.current === 'url'
  const sizesKey = (opts.sizes ?? [defaultSize]).join(',')
  const sizes = useMemo<readonly number[]>(() => sizesKey.split(',').map(Number), [sizesKey])

  const opensOn = useRef<number | null>(null)
  if (opensOn.current === null) opensOn.current = opts.startAt === 'last' && total !== null ? Math.max(1, Math.ceil(total / defaultSize)) : 1
  // The mode never changes after the first render, so the same hook runs every time.
  const store = url ? useUrlStore(prefix, defaultSize) : useStateStore(opensOn.current)
  const { rawPage, rawSize, commit } = store

  const askedSize = positive(rawSize)
  const size = askedSize !== null && sizes.includes(askedSize) ? askedSize : defaultSize
  const askedPage = positive(rawPage) ?? 1
  const pages = total === null ? askedPage : Math.max(1, Math.ceil(total / size))
  const page = Math.min(askedPage, pages)
  const offset = (page - 1) * size
  const first = total === 0 ? 0 : offset + 1
  const last = total === null ? offset + size : Math.min(offset + size, total)

  const now = useRef({ page, size, pages })
  now.current = { page, size, pages }

  // A bad address (or a page that no longer exists) is replaced by the nearest good one, once the list length is known. In state
  // mode only a page past the end can be wrong: the stored page is corrected, so the list regrowing never revives it.
  useEffect(() => {
    if (total === null) return
    if (!url) {
      if (askedPage > page) commit({ page, size }, true)
      return
    }
    const rightPage = page > 1 ? String(page) : null
    const rightSize = size !== defaultSize ? String(size) : null
    if (rawPage !== rightPage || rawSize !== rightSize) commit({ page, size }, true)
  }, [url, total, page, askedPage, size, defaultSize, rawPage, rawSize, commit])

  // The rows themselves changed (a filter, a search): back to page 1. Not on the first render: a deep link keeps its page.
  const lastReset = useRef(resetOn)
  useEffect(() => {
    const before = lastReset.current
    lastReset.current = resetOn
    if (!before || !resetOn || sameValues(before, resetOn)) return
    if (rawPage !== null) commit({ page: 1, size: now.current.size }, true)
  })

  const setPage = useCallback(
    (n: number): void => {
      const cur = now.current
      const to = Math.min(Math.max(1, Math.trunc(n) || 1), cur.pages)
      if (to !== cur.page) commit({ page: to, size: cur.size }, false)
    },
    [commit],
  )
  const setSize = useCallback(
    (n: number): void => {
      if (!sizes.includes(n) || n === now.current.size) return
      commit({ page: 1, size: n }, false)
    },
    [commit, sizes],
  )

  return { page, size, pages, offset, limit: size, first, last, total, sizes, setPage, setSize }
}

/** The rows of the current page. */
export function pageSlice<T>(items: readonly T[], p: { offset: number; limit: number }): T[] {
  return items.slice(p.offset, p.offset + p.limit)
}

/** The answer-ordering guard for a list that is fetched page by page: `begin()` before each request, and ignore the answer
 *  when the function it returned says it is no longer the newest (a slower answer to an older page must never replace a
 *  newer one), or the component is gone. */
export function useRequestSequence(): { begin: () => () => boolean } {
  const sequence = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const begin = useCallback((): (() => boolean) => {
    const mine = ++sequence.current
    return () => alive.current && mine === sequence.current
  }, [])
  return { begin }
}
