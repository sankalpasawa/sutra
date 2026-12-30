import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/** What the address of a page asks for, and the way to change a part of it: an empty value takes its key away, and every other key stays. */
export function useAddress<K extends string>(): [URLSearchParams, (to: Partial<Record<K, string>>, replace?: boolean) => void] {
  const [params, setParams] = useSearchParams()
  const go = useCallback(
    (to: Partial<Record<K, string>>, replace = false) =>
      setParams((was) => {
        const next = new URLSearchParams(was)
        for (const [k, v] of Object.entries<string | undefined>(to)) if (v) next.set(k, v)
          else next.delete(k)
        return next
      }, { replace }),
    [setParams],
  )
  return [params, go]
}
