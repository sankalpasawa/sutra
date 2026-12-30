import { useCallback, useState } from 'react'

/** A part of the page that comes with `lazy` and can be fetched again. React keeps a load that failed for good, so `again` makes a new one, for this place
 *  and for every place that opens later. */
export function refetchable<T extends object>(make: () => T): () => [T, () => void] {
  let part = make()
  return () => {
    const [shown, show] = useState(part)
    const again = useCallback(() => {
      part = make()
      show(part)
    }, [])
    return [shown, again]
  }
}
