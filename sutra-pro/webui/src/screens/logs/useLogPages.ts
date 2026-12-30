import { useEffect, useRef, useState } from 'react'
import { LOG_PAGE_SIZES } from '../../api/atomLog'
import type { AtomLog } from '../../hooks/useLogs'
import { usePagedList } from '../../hooks/usePagedList'
import type { PagedList } from '../../hooks/usePagedList'

/** The pages of the work log. Only its newest part is read at first; a page past what is read brings the part below, and is shown when it is there.
 *  `shown` is how many of the read steps fit the pick; while something is picked the count is of those only. */
export function useLogPages(log: AtomLog, shown: number, picked: boolean, resetOn: readonly unknown[]): { list: PagedList; offset: number; busy: boolean } {
  const { status, total, error, canLoadOlder, loadingOlder, loadOlder } = log
  const known = !picked && canLoadOlder && total !== null
  const all = known ? Math.max(total, shown) : shown
  const paged = usePagedList({
    // with a pick the older steps are not counted, so one more page stays open while there are any
    total: status === 'ready' ? (known ? all : shown + (canLoadOlder ? LOG_PAGE_SIZES[0] : 0)) : null,
    defaultSize: LOG_PAGE_SIZES[0],
    sizes: LOG_PAGE_SIZES,
    mode: 'state',
    resetOn,
  })
  const { page, size, setPage, setSize } = paged
  const [want, setWant] = useState<number | null>(null)
  const asked = useRef(false)

  useEffect(() => {
    if (want === null || status !== 'ready') return
    const end = (): void => {
      asked.current = false
      setWant(null)
    }
    if (shown > (want - 1) * size) {
      end()
      setPage(want)
    } else if (!canLoadOlder) {
      end()
      setPage(Math.max(1, Math.ceil(shown / size)))
    } else if (!loadingOlder) {
      if (asked.current && error) return end() // the read failed: the steps stay, the page says so, and nothing turns
      asked.current = true
      loadOlder()
    }
  }, [want, shown, size, status, canLoadOlder, loadingOlder, error, loadOlder, setPage])
  // another pick is another list: a page asked for in the old one is not wanted any more
  useEffect(() => setWant(null), resetOn)

  return {
    offset: paged.offset,
    busy: loadingOlder || want !== null,
    list: {
      ...paged,
      total: all,
      first: shown === 0 ? 0 : paged.first,
      last: Math.min(paged.last, shown),
      setPage: (to) => {
        if (to === page) return
        if (shown > (to - 1) * size) {
          setWant(null)
          setPage(to)
        } else setWant(to)
      },
      setSize: (n) => {
        setWant(null)
        setSize(n)
      },
    },
  }
}
