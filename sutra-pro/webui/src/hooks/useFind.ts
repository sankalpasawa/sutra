import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { fetchFind, findErrorWords, isFindable } from '../api/find'
import type { FindResult } from '../api/find'
import { mockProjects } from '../data/mock'
import { teamRoute } from '../lib/routes'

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

/** A cross-org result from the mock projects: name match only (no server, so no purpose or transcripts). */
function mockFind(query: string): FindResult {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const teams = mockProjects
    .filter((p) => words.every((w) => p.name.toLowerCase().includes(w)))
    .slice(0, 20)
    .map((p) => ({ teamId: p.id, label: p.name, why: 'matched on name', route: teamRoute(p.id) }))
  return { teams, chats: [], truncated: false, empty: teams.length === 0 }
}

/** Find a project or its work across the whole org (GET /api/find). Served app: debounced reads, 'searching' then
 *  'ready' with the server's teams and chat hits, or 'error' with nothing — never sample rows. Vite dev / tests: the
 *  mock projects, name-matched, synchronously. */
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
    if (!LIVE) {
      setStatus('ready')
      setResult(mockFind(text))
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
      if (!LIVE) {
        run(text)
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
