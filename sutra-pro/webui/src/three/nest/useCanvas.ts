import { lazy, useCallback, useState } from 'react'
import type { ComponentType, LazyExoticComponent } from 'react'

/** A part of the page that is fetched when it is first needed and can be fetched again. React keeps a load that failed for good, so `again` makes a new one,
 *  for this place and for every place that opens later. */
export function refetchable<P>(load: () => Promise<{ default: ComponentType<P> }>): () => [LazyExoticComponent<ComponentType<P>>, () => void] {
  let part = lazy(load)
  return () => {
    const [Part, setPart] = useState(() => part)
    const again = useCallback(() => {
      part = lazy(load)
      setPart(part)
    }, [])
    return [Part, again]
  }
}

/** Three.js is a chunk of its own: it is fetched when the first picture is drawn. */
export const useCanvas = refetchable(() => import('./NestCanvas'))
