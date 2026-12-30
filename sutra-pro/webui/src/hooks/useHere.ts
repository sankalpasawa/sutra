import { useEffect, useRef } from 'react'

/** True while the page is open: an answer that comes when the owner has gone on must not take them back. */
export function useHere(): { readonly current: boolean } {
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  return here
}
