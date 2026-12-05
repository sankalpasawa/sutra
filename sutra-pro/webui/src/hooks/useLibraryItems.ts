import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSkills, fetchTemplates } from '../api/libraryItems'
import type { LibraryOrigin, LibraryPage, LibrarySkill, LibraryTemplate } from '../api/libraryItems'
import { usePagedList, useRequestSequence } from './usePagedList'
import type { PagedList } from './usePagedList'

export interface LibraryItemsState<T> {
  /** loading: nothing answered yet; ready: `page` is the newest answer; error: the newest request failed (nothing is shown). */
  status: 'loading' | 'ready' | 'error'
  page: LibraryPage<T> | null
  /** A request is out; the rows of the last answer stay on screen until it answers. */
  busy: boolean
  /** The size of the list the newest answer is about, or `null` while that answer is about another search or filter
   *  (a pager must not clamp a page against the length of a different list). */
  total: number | null
  /** Ask the same page again (the second request is IDENTICAL to the first). */
  reload: () => void
}

interface Answer<T> {
  status: 'loading' | 'ready' | 'error'
  page: LibraryPage<T> | null
  /** The search and filter the answer was asked with. */
  filterKey: string
}

/** One page of the Library (GET /api/vault/library), read again whenever the filter or the page changes. An answer to an older
 *  request never replaces a newer one. Nothing is invented: a failed read shows `error` and no rows. */
function useLibraryRead<T>(filterKey: string, pageKey: string, read: () => Promise<LibraryPage<T>>): LibraryItemsState<T> {
  const [answer, setAnswer] = useState<Answer<T>>({ status: 'loading', page: null, filterKey })
  const [busy, setBusy] = useState(true)
  const [tick, setTick] = useState(0)
  const { begin } = useRequestSequence()
  const latestRead = useRef(read)
  latestRead.current = read

  useEffect(() => {
    const current = begin()
    setBusy(true)
    latestRead.current().then(
      (page) => {
        if (!current()) return
        setAnswer({ status: 'ready', page, filterKey })
        setBusy(false)
      },
      () => {
        if (!current()) return
        setAnswer({ status: 'error', page: null, filterKey })
        setBusy(false)
      },
    )
  }, [filterKey, pageKey, tick, begin])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const total = answer.page && answer.filterKey === filterKey ? answer.page.total : null
  return { status: answer.status, page: answer.page, busy, total, reload }
}

export interface LibraryListOptions {
  /** The settled search text. */
  q: string
  defaultSize: number
  sizes: readonly number[]
}

export interface LibraryList<T> {
  list: PagedList
  items: LibraryItemsState<T>
}

/** The Templates tab's data: `list` is the pager (its page and size live in the address), `items` the rows it asks the server for.
 *  The pager needs the length of the list and the request needs the pager's offset, so the length is the one the previous answer gave. */
export function useTemplateList(opts: LibraryListOptions & { origins: readonly LibraryOrigin[] }): LibraryList<LibraryTemplate> {
  const [total, setTotal] = useState<number | null>(null)
  const list = usePagedList({ total, defaultSize: opts.defaultSize, sizes: opts.sizes, mode: 'url' })
  const origins = opts.origins.join(',')
  const items = useLibraryRead(
    `template|${origins}|${opts.q}`,
    `${list.offset}|${list.limit}`,
    () => fetchTemplates({ origins: origins ? (origins.split(',') as LibraryOrigin[]) : [], q: opts.q, offset: list.offset, limit: list.limit }),
  )
  useEffect(() => setTotal(items.total), [items.total])
  return { list, items }
}

/** The Skills tab's data (see `useTemplateList`). A skill is listed only when an agent made it; today the server lists none. */
export function useSkillList(opts: LibraryListOptions): LibraryList<LibrarySkill> {
  const [total, setTotal] = useState<number | null>(null)
  const list = usePagedList({ total, defaultSize: opts.defaultSize, sizes: opts.sizes, mode: 'url' })
  const items = useLibraryRead(`skill||${opts.q}`, `${list.offset}|${list.limit}`, () =>
    fetchSkills({ q: opts.q, offset: list.offset, limit: list.limit }),
  )
  useEffect(() => setTotal(items.total), [items.total])
  return { list, items }
}
