import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

/** The size of an element, and again whenever it changes; null before it stands on the page. */
export function useBox<T extends HTMLElement>(): [RefObject<T>, { w: number; h: number } | null] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const measure = useCallback(() => {
    const el = ref.current
    if (el) setSize((s) => (s && s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
  }, [])
  useLayoutEffect(() => {
    measure()
    if (!ref.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [measure])
  return [ref, size]
}
