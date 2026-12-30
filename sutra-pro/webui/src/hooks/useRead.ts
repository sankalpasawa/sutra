import { useCallback, useEffect, useState } from 'react'

export type Read<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'failed'; error: unknown }
export interface Reading<T> {
  read: Read<T>
  again: () => void
}

const LOADING = { status: 'loading' } as const

/** Reads one answer for a panel, and reads it again whenever `key` changes. What is shown stays until the new answer is here; a read that fails later
 *  keeps it too, so only a first read can fail. `of` names what the answer is about: another subject begins with nothing, and never shows the words of the
 *  one before. (A panel that changes its subject as a whole takes a React `key` instead.) No fetcher: there is nothing to ask yet. */
export function useRead<T>(fetcher: (() => Promise<T>) | null, key: string, of = ''): Reading<T> {
  const [had, setHad] = useState<{ of: string; read: Read<T> }>({ of, read: LOADING })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!fetcher) return
    let alive = true
    fetcher().then(
      (data) => alive && setHad({ of, read: { status: 'ready', data } }),
      (error: unknown) => alive && setHad((was) => (was.of === of && was.read.status === 'ready' ? was : { of, read: { status: 'failed', error } })),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the fetcher reads by
  }, [key, of, tick])
  const again = useCallback(() => {
    setHad((was) => (was.read.status === 'ready' ? was : { ...was, read: LOADING }))
    setTick((n) => n + 1)
  }, [])
  return { read: had.of === of ? had.read : LOADING, again }
}
