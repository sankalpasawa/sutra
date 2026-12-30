import { useCallback, useEffect, useRef, useState } from 'react'

/** One row that leaves the list. `key` is its own for good: the server gives no number twice. */
export interface Out {
  key: string
  /** What the line with Undo says. */
  text: string
  send: () => Promise<unknown>
}

export interface TakeOut {
  /** The one that can still be taken back. */
  waiting: Out | null
  /** The rows that the list leaves out. */
  gone: ReadonlySet<string>
  /** The last one that the server refused: its row is back. */
  refused: { key: string; why: string } | null
  take: (row: Out) => void
  undo: () => void
  /** The time to take it back is over: it goes to the server now. */
  settle: () => Promise<void>
}

/** Nothing can bring back what the server deleted, so it hears of it only when the time for Undo is over, when the page or the window is left, or when a
 *  second one goes. */
export function useTakeOut(reload: () => void): TakeOut {
  const [waiting, setWaiting] = useState<Out | null>(null)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const [refused, setRefused] = useState<TakeOut['refused']>(null)
  const now = useRef<Out | null>(null)

  const wait = useCallback((row: Out | null): void => {
    now.current = row
    setWaiting(row)
  }, [])
  const back = useCallback((key: string): void => setGone((all) => new Set([...all].filter((k) => k !== key))), [])
  const settle = useCallback(async (): Promise<void> => {
    const row = now.current
    if (!row) return
    wait(null)
    try {
      await row.send()
    } catch (err) {
      back(row.key)
      setRefused({ key: row.key, why: err instanceof Error && err.message ? err.message : 'That did not work. Try again.' })
    }
    reload()
  }, [back, reload, wait])
  const take = (row: Out): void => {
    void settle()
    setRefused(null)
    setGone((all) => new Set([...all, row.key]))
    wait(row)
  }
  const undo = (): void => {
    if (!now.current) return
    back(now.current.key)
    wait(null)
  }
  useEffect(() => {
    const leave = (): void => void settle()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [settle])
  return { waiting, gone, refused, take, undo, settle }
}
