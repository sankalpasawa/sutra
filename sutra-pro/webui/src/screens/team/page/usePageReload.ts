import { useEffect, useState } from 'react'
import { subscribeEvents } from '../../../api/events'

/** The fewest milliseconds between two reloads of the page frame, however many frames the stream sends. */
export const PAGE_RELOAD_MS = 2000
const CHANGED: ReadonlySet<string> = new Set(['task.updated', 'atom.updated'])

/** A counter that goes up when the page the team is building may have changed: the run's `task.updated` and `atom.updated` frames on the shared
 *  stream, at most one step per `PAGE_RELOAD_MS` (the first frame arms a timer; the ones that come before it fires add nothing). Does not move
 *  while `enabled` is false (a finished or saved run: its page does not change). The frame remounts when the counter moves. */
export function usePageReload(enabled: boolean): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = subscribeEvents(
      (e) => {
        if (!CHANGED.has(e.type) || timer !== null) return
        timer = setTimeout(() => {
          timer = null
          setN((x) => x + 1)
        }, PAGE_RELOAD_MS)
      },
      ['task', 'atom'],
    )
    return () => {
      off()
      if (timer !== null) clearTimeout(timer)
    }
  }, [enabled])
  return n
}
