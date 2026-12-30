import { useCallback, useEffect, useRef, useState } from 'react'
import { SEARCH_MAX, fetchVaultSearch } from '../../api/vault'
import type { VaultHit } from '../../api/vault'

export const SEARCH_DELAY_MS = 300
export const SEARCH_PAGE = 20

export interface VaultSearch {
  /** The words the notes on screen were found by; they lag behind the box while the next answer is on its way. */
  answered: string
  hits: VaultHit[]
  total: number
  busy: boolean
  /** Why the last question had no answer; null when it had one. */
  failed: { error: unknown } | null
  more: () => void
  again: () => void
}
type Answer = { q: string; hits: VaultHit[]; total: number }
const NONE: Answer = { q: '', hits: [], total: 0 }

/** The notes that have the words `text`, a page at a time. It asks when the hand rests, and a late answer never replaces a newer one. */
export function useSearch(text: string): VaultSearch {
  const q = text.slice(0, SEARCH_MAX).trim()
  const [answer, setAnswer] = useState<Answer>(NONE), [busy, setBusy] = useState(false), [failed, setFailed] = useState<{ error: unknown } | null>(null), [tick, setTick] = useState(0)
  const turn = useRef(0)
  const ask = useCallback((words: string, had: VaultHit[]): void => {
    const mine = ++turn.current
    setBusy(true)
    setFailed(null)
    fetchVaultSearch(words, had.length, SEARCH_PAGE).then(
      (page) => {
        if (mine !== turn.current) return
        const known = new Set(had.map((h) => h.id))
        setAnswer({ q: words, hits: [...had, ...page.hits.filter((h) => !known.has(h.id))], total: page.total })
        setBusy(false)
      },
      (error: unknown) => {
        if (mine !== turn.current) return
        setFailed({ error })
        setBusy(false)
      },
    )
  }, [])
  useEffect(() => {
    if (!q) {
      turn.current++
      setAnswer(NONE)
      setBusy(false)
      setFailed(null)
      return
    }
    setBusy(true)
    const wait = window.setTimeout(() => ask(q, []), SEARCH_DELAY_MS)
    return () => window.clearTimeout(wait)
  }, [q, tick, ask])
  useEffect(() => () => void turn.current++, [])
  return { answered: answer.q, hits: answer.hits, total: answer.total, busy, failed, more: () => ask(q, answer.hits), again: () => setTick((n) => n + 1) }
}
