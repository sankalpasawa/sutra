import { useEffect, useState } from 'react'
import { getAttention } from '../data/source'

/** The live count for the attention badge (sidebar, ribbon, project header).
 *  Reads GET /api/needs-you through the source seam: 0 until an agent run raises
 *  something — never a hardcoded number. Matches useAttention's fetch-on-mount. */
export function useNeedsYouCount(): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let alive = true
    getAttention()
      .then((rows) => {
        if (alive) setCount(rows.length)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return count
}
