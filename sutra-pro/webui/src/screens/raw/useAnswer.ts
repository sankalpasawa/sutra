import { useCallback, useEffect, useState } from 'react'

export type Answer<T> = { status: 'loading'; data: null } | { status: 'ready'; data: T } | { status: 'failed'; data: null; error: unknown }
const LOADING = { status: 'loading', data: null } as const

/** The answer to the question that `key` names. Another key has no answer yet, so what belongs to one team or run is never shown for another; '' asks nothing. */
export function useAnswer<T>(key: string, read: () => Promise<T>): Answer<T> & { again: () => void } {
  const [had, setHad] = useState<{ key: string; answer: Answer<T> }>({ key: '', answer: LOADING })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!key) return
    let alive = true
    read().then(
      (data) => alive && setHad({ key, answer: { status: 'ready', data } }),
      (error: unknown) => alive && setHad({ key, answer: { status: 'failed', data: null, error } }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything that `read` asks by
  }, [key, tick])
  const again = useCallback(() => {
    setHad((was) => (was.answer.status === 'failed' ? { key: '', answer: LOADING } : was))
    setTick((n) => n + 1)
  }, [])
  return { ...(key && had.key === key ? had.answer : LOADING), again }
}
