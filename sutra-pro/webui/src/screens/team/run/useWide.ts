import { useSyncExternalStore } from 'react'

/** From this width on the column at the right has room beside the run without being asked for. */
const WIDE = '(min-width: 1180px)'
const query = (): MediaQueryList | undefined => window.matchMedia?.(WIDE)

export const useWide = (): boolean =>
  useSyncExternalStore(
    (onChange) => {
      const q = query()
      q?.addEventListener?.('change', onChange)
      return () => q?.removeEventListener?.('change', onChange)
    },
    () => query()?.matches ?? true,
  )
