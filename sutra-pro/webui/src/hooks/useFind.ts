import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchFind, findErrorWords, isFindable } from '../api/find'
import type { FindResult } from '../api/find'

/** The find box debounces by this before it asks the server (team_find.js:22 DEBOUNCE_MS). */
export const FIND_DEBOUNCE_MS = 220

export type FindStatus = 'idle' | 'searching' | 'ready' | 'error'

export interface FindView {
  query: string
  setQuery: (text: string) => void
  clear: () => void
  status: FindStatus
  result: FindResult | null
  error: string
  /** The query has a word worth searching (so results are expected). */
  active: boolean
}

const EMPTY: FindResult = { teams: [], chats: [], truncated: false, empty: true }

/** Find a project or its work across the whole org (GET /api/find). Debounced reads, 'searching' then
 *  'ready' with the server's teams and chat hits, or 'error' with nothing — never sample rows. */
export function useFind(): FindView {
  const [query, setQueryText] = useState('')
  const [status, setStatus] = useState<FindStatus>('idle')
  const [result, setResult] = useState<FindResult | null>(null)
  const [error, setError] = useState('')
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sequence = useRef(0)
  const alive = useRef(true)

  const active = useMemo(() => isFindable(query), [query])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (pause.current) clearTimeout(pause.current)
    }
  }, [])

  const run = useCallback((text: string) => {
    const mine = ++sequence.current
    if (!isFindable(text)) {
      setStatus('idle')
      setResult(null)
      setError('')
      return
    }
    setStatus('searching')
    fetchFind(text).then(
      (res) => {
        if (!alive.current || mine !== sequence.current) return
        setResult(res)
        setStatus('ready')
        setError('')
      },
      (err: unknown) => {
        if (!alive.current || mine !== sequence.current) return
        setResult(null)
        setStatus('error')
        setError(findErrorWords(err))
      },
    )
  }, [])

  const setQuery = useCallback(
    (text: string) => {
      setQueryText(text)
      if (pause.current) clearTimeout(pause.current)
      pause.current = null
      if (!isFindable(text)) {
        sequence.current += 1 // drop any answer still on its way
        setStatus('idle')
        setResult(null)
        setError('')
        return
      }
      pause.current = setTimeout(() => {
        pause.current = null
        run(text)
      }, FIND_DEBOUNCE_MS)
    },
    [run],
  )

  const clear = useCallback(() => {
    if (pause.current) clearTimeout(pause.current)
    pause.current = null
    sequence.current += 1
    setQueryText('')
    setStatus('idle')
    setResult(null)
    setError('')
  }, [])

  return { query, setQuery, clear, status, result: result ?? (active ? null : EMPTY), error, active }
}
