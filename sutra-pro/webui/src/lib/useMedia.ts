import { useSyncExternalStore } from 'react'

/** Whether a media query holds now; it follows the window. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const mq = window.matchMedia?.(query)
      mq?.addEventListener?.('change', changed)
      return () => mq?.removeEventListener?.('change', changed)
    },
    () => window.matchMedia?.(query)?.matches === true,
  )
}
