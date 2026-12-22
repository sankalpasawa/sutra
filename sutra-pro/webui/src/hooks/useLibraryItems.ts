import { useCallback, useEffect, useState } from 'react'
import { fetchSkills } from '../api/libraryItems'
import type { LibraryKind, LibraryPage, LibrarySkill } from '../api/libraryItems'
import { useRequestSequence } from './usePagedList'

export interface LibraryItemsRequest {
  kind: LibraryKind
  /** The settled search text. */
  q: string
  offset: number
  limit: number
}

export interface LibraryItemsState<T> {
  /** loading: nothing answered yet; ready: `page` is the newest answer; error: the newest request failed (nothing is shown). */
  status: 'loading' | 'ready' | 'error'
  page: LibraryPage<T> | null
  /** A request is out; the rows of the last answer stay on screen until it answers. */
  busy: boolean
  /** Ask the same page again (the second request is IDENTICAL to the first). */
  reload: () => void
}

/** One page of the Library (GET /api/vault/library), read again whenever the kind, the search text or the page changes.
 *  An answer to an older request never replaces a newer one. Nothing is invented: a failed read shows `error` and no rows. */
export function useLibraryItems(req: LibraryItemsRequest): LibraryItemsState<LibrarySkill> {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; page: LibraryPage<LibrarySkill> | null }>({ status: 'loading', page: null })
  const [busy, setBusy] = useState(true)
  const [tick, setTick] = useState(0)
  const { begin } = useRequestSequence()

  useEffect(() => {
    const current = begin()
    setBusy(true)
    fetchSkills({ q: req.q, offset: req.offset, limit: req.limit }).then(
      (page) => {
        if (!current()) return
        setState({ status: 'ready', page })
        setBusy(false)
      },
      () => {
        if (!current()) return
        setState({ status: 'error', page: null })
        setBusy(false)
      },
    )
  }, [req.kind, req.q, req.offset, req.limit, tick, begin])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, busy, reload }
}
