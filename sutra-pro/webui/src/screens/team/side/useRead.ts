import { useCallback, useEffect, useState } from 'react'

export type Read<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'failed' }

/** Reads one answer for a panel, and reads it again whenever `key` changes. What is shown stays until the new answer is here; a read that fails later
 *  keeps it too, so only a first read can fail. Give the panel a React `key` when it changes its subject. */
export function useRead<T>(fetcher: () => Promise<T>, key: string): { read: Read<T>; again: () => void } {
  const [read, setRead] = useState<Read<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    fetcher().then(
      (data) => alive && setRead({ status: 'ready', data }),
      () => alive && setRead((was) => (was.status === 'ready' ? was : { status: 'failed' })),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the fetcher reads by
  }, [key, tick])
  const again = useCallback(() => {
    setRead((was) => (was.status === 'ready' ? was : { status: 'loading' }))
    setTick((n) => n + 1)
  }, [])
  return { read, again }
}
