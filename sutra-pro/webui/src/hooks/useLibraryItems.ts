import { useCallback, useEffect, useState } from 'react'
import { fetchSkills, fetchTemplates } from '../api/libraryItems'
import type { LibraryKind, LibraryOrigin, LibraryPage, LibrarySkill, LibraryTemplate, SkillStatus } from '../api/libraryItems'
import { useRequestSequence } from './usePagedList'

export interface LibraryItemsRequest {
  kind: LibraryKind
  /** Templates only; empty = every listed origin. */
  origins: readonly LibraryOrigin[]
  /** Skills only: those that stand here; '' for all. */
  standing?: SkillStatus | ''
  /** The settled search text. */
  q: string
  offset: number
  limit: number
}

type ItemOf<K extends LibraryKind> = K extends 'skill' ? LibrarySkill : LibraryTemplate

export interface LibraryItemsState<T> {
  /** loading: nothing answered yet; ready: `page` is the newest answer; error: the newest request failed (nothing is shown). */
  status: 'loading' | 'ready' | 'error'
  page: LibraryPage<T> | null
  /** Why the newest request failed. */
  error?: unknown
  /** A request is out; the rows of the last answer stay on screen until it answers. */
  busy: boolean
  /** Ask the same page again (the second request is IDENTICAL to the first). */
  reload: () => void
}

/** One page of the Library (GET /api/vault/library), read again whenever the kind, the origins, the search text or the page changes.
 *  An answer to an older request never replaces a newer one. Nothing is invented: a failed read shows `error` and no rows. */
export function useLibraryItems<K extends LibraryKind>(req: LibraryItemsRequest & { kind: K }): LibraryItemsState<ItemOf<K>> {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; page: LibraryPage<ItemOf<K>> | null; error?: unknown }>({ status: 'loading', page: null })
  const [busy, setBusy] = useState(true)
  const [tick, setTick] = useState(0)
  const { begin } = useRequestSequence()
  const origins = req.origins.join(',')

  useEffect(() => {
    const current = begin()
    setBusy(true)
    const asked = { q: req.q, offset: req.offset, limit: req.limit }
    const read: Promise<LibraryPage<LibraryTemplate | LibrarySkill>> =
      req.kind === 'skill'
        ? fetchSkills({ ...asked, standing: req.standing })
        : fetchTemplates({ ...asked, origins: origins ? (origins.split(',') as LibraryOrigin[]) : [] })
    read.then(
      (page) => {
        if (!current()) return
        setState({ status: 'ready', page: page as LibraryPage<ItemOf<K>> })
        setBusy(false)
      },
      (error: unknown) => {
        if (!current()) return
        setState({ status: 'error', page: null, error })
        setBusy(false)
      },
    )
  }, [req.kind, origins, req.standing, req.q, req.offset, req.limit, tick, begin])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, busy, reload }
}
