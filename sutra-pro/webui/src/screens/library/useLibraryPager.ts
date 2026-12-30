import { useEffect, useState } from 'react'
import { usePagedList } from '../../hooks/usePagedList'
import type { PagedList } from '../../hooks/usePagedList'
import { useLibraryItems } from '../../hooks/useLibraryItems'
import type { LibraryItemsState } from '../../hooks/useLibraryItems'
import { filterKeyOf } from '../../api/libraryItems'
import type { LibraryKind, LibraryOrigin, LibrarySkill, LibraryTemplate, SkillStatus } from '../../api/libraryItems'

/** Rows of a shelf on one page: what fits a window without scrolling. */
export const SHELF_PAGE = 10

/** The pager and the page of a Library shelf, wired to each other: the pager needs the total before the page is asked for, and the page
 *  answers with it. The total is kept with the filter it counted (`LibraryPage.filter`) and is the pager's ONLY while the screen
 *  still asks for that filter, otherwise `null` ("still loading", no clamping). Without that, Back from a filter to the page the
 *  person was on would clamp the restored `?page=` against the other filter's smaller total and replace the address with page 1. */
export function useLibraryPager<K extends LibraryKind>(
  kind: K,
  opts: { origins?: readonly LibraryOrigin[]; standing?: SkillStatus | ''; q: string },
): { list: PagedList; items: LibraryItemsState<K extends 'skill' ? LibrarySkill : LibraryTemplate> } {
  const [counted, setCounted] = useState<{ filter: string; total: number } | null>(null)
  const list = usePagedList({ total: counted && counted.filter === filterKeyOf(opts) ? counted.total : null, defaultSize: SHELF_PAGE, mode: 'url' })
  const items = useLibraryItems({ kind, origins: opts.origins ?? [], standing: opts.standing, q: opts.q, offset: list.offset, limit: list.limit })
  const page = items.page
  useEffect(() => setCounted(page ? { filter: page.filter, total: page.total } : null), [page])
  return { list, items }
}
