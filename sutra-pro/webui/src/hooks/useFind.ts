import { useEffect, useRef, useState } from 'react'
import { fetchFind, isFindable } from '../api/find'
import type { FindResult } from '../api/find'
import { fetchResults, filesNamed } from '../api/results'
import type { Result } from '../api/results'
import { findWords } from '../api/sections'
import { fetchVaultSearch } from '../api/vault'
import type { VaultHit } from '../api/vault'

/** How long after the last key the server is asked. */
export const FIND_DEBOUNCE_MS = 220
/** How many notes of the Vault, and how many files that the teams made, one search shows. */
export const FIND_NOTES = 6

interface Answer {
  /** The words it is for. */
  of: string
  result: FindResult | null
  notes: VaultHit[]
  /** Files of finished work, found by their names; a file that stands among `notes` is not here again. */
  files: ReturnType<typeof filesNamed>
  /** There is more than is shown. */
  more: boolean
  /** What could not be searched, in words. */
  missed: string
  /** Neither place could be searched. */
  blind: boolean
}
const NO_NOTES = { total: 0, hits: [] }
const NOTHING: Answer = { of: '', result: null, notes: [], files: [], more: false, missed: '', blind: false }

export interface FindView extends Answer {
  query: string
  setQuery: (text: string) => void
  /** From the first letter until everything has answered. What was found for the words before (`of`) is still there meanwhile. */
  searching: boolean
}

/** The words of the Find window, looked up in the whole company and its chats (GET /api/find), in the Vault (GET /api/vault/search) and in the names of
 *  the files that the teams made (GET /api/results, read once). They are shown together, so the list changes once; one that fails is named, and the others
 *  still count. `companyOnly` asks the first of them alone. */
export function useFind(companyOnly = false): FindView {
  const [query, setQuery] = useState('')
  const [answer, setAnswer] = useState(NOTHING)
  const made = useRef<Promise<Result[] | null> | null>(null)
  const words = query.trim()
  const active = isFindable(words)

  useEffect(() => {
    if (!active) return setAnswer(NOTHING)
    let alive = true
    // after a failure the next words ask again
    if (!companyOnly) made.current ??= fetchResults().catch(() => (made.current = null))
    const timer = setTimeout(() => {
      void Promise.all([Promise.allSettled([fetchFind(words), companyOnly ? NO_NOTES : fetchVaultSearch(words, 0, FIND_NOTES)]), companyOnly ? [] : made.current]).then(([[org, vault], results]) => {
        if (!alive) return
        const missed = [org.status === 'rejected' && 'the company and its chats', (vault.status === 'rejected' || !results) && 'notes and files'].filter(Boolean)
        const notes = vault.status === 'fulfilled' ? vault.value.hits : []
        const files = filesNamed(results ?? [], findWords(words)).filter((f) => !notes.some((n) => n.id === `departments/${f.of.team}/runs/${f.of.run}/${f.path}`))
        setAnswer({
          of: words,
          result: org.status === 'fulfilled' ? org.value : null,
          notes,
          files: files.slice(0, FIND_NOTES),
          more: files.length > FIND_NOTES || (org.status === 'fulfilled' && org.value.truncated) || (vault.status === 'fulfilled' && vault.value.total > notes.length),
          missed: missed.length ? `It could not look in ${missed.join(', nor in ')}.` : '',
          blind: missed.length === 2,
        })
      })
    }, FIND_DEBOUNCE_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [words, active, companyOnly])

  return { ...answer, query, setQuery, searching: active && answer.of !== words }
}
