import { useEffect, useState } from 'react'
import { fetchFind, isFindable } from '../api/find'
import type { FindResult } from '../api/find'
import { fetchVaultSearch } from '../api/vault'
import type { VaultHit } from '../api/vault'

/** How long after the last key the server is asked. */
export const FIND_DEBOUNCE_MS = 220
/** How many notes and files of the Vault one search shows. */
export const FIND_NOTES = 6

interface Answer {
  /** The words it is for. */
  of: string
  result: FindResult | null
  notes: VaultHit[]
  /** What could not be searched, in words. */
  missed: string
  /** Neither place could be searched. */
  blind: boolean
}
const NOTHING: Answer = { of: '', result: null, notes: [], missed: '', blind: false }

export interface FindView extends Answer {
  query: string
  setQuery: (text: string) => void
  /** From the first letter until everything has answered. What was found for the words before (`of`) is still there meanwhile. */
  searching: boolean
}

/** The words of the Find window, looked up in the whole company and its chats (GET /api/find) and in the Vault (GET /api/vault/search). The two are
 *  shown together, so the list changes once; one that fails is named, and the other still counts. */
export function useFind(): FindView {
  const [query, setQuery] = useState('')
  const [answer, setAnswer] = useState(NOTHING)
  const words = query.trim()
  const active = isFindable(words)

  useEffect(() => {
    if (!active) return setAnswer(NOTHING)
    let alive = true
    const timer = setTimeout(() => {
      void Promise.allSettled([fetchFind(words), fetchVaultSearch(words, 0, FIND_NOTES)]).then(([org, vault]) => {
        if (!alive) return
        const missed = [org.status === 'rejected' && 'the company and its chats', vault.status === 'rejected' && 'notes and files'].filter(Boolean)
        setAnswer({
          of: words,
          result: org.status === 'fulfilled' ? org.value : null,
          notes: vault.status === 'fulfilled' ? vault.value.hits : [],
          missed: missed.length ? `It could not look in ${missed.join(', nor in ')}.` : '',
          blind: missed.length === 2,
        })
      })
    }, FIND_DEBOUNCE_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [words, active])

  return { ...answer, query, setQuery, searching: active && answer.of !== words }
}
