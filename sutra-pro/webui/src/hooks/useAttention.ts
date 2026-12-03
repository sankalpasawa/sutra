import { useEffect, useState } from 'react'
import { getAttention } from '../data/source'
import type { AttentionItem } from '../api/types'

/** The owner's cross-project inbox. `null` while loading, `[]` when nothing
 *  waits (the calm empty state), else the items. Lives on the single mock-vs-live
 *  seam in data/source.ts, so it shows real `/api/needs-you` items when the app
 *  is served by the backend and mock otherwise. */
export function useAttention(): AttentionItem[] | null {
  const [items, setItems] = useState<AttentionItem[] | null>(null)
  useEffect(() => {
    let alive = true
    getAttention()
      .then((rows) => {
        if (alive) setItems(rows)
      })
      .catch(() => {
        if (alive) setItems([])
      })
    return () => {
      alive = false
    }
  }, [])
  return items
}
