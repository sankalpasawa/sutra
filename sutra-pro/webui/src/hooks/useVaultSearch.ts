import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { VaultHit } from '../api/types'
import { fetchVaultSearch } from '../api/live'
import { usePagedList, useRequestSequence, type PagedList } from './usePagedList'

export const SEARCH_DELAY_MS = 300
/** The server refuses a longer text (api/vault.py: `q` is at most 300 characters, a 422 otherwise). */
export const SEARCH_MAX = 300
export const SEARCH_SIZES = [20, 50] as const

export interface VaultSearch {
  /** The box holds something to search for: the results replace the tree. */
  active: boolean
  /** The text the box holds, trimmed and cut to what the server accepts. */
  term: string
  /** The words the rows on screen answer (they lag the box by the delay and the round trip). */
  answered: string
  rows: VaultHit[]
  /** A request is out; the old rows stay until its answer arrives. */
  busy: boolean
  error: string
  list: PagedList
}

/** Why a search failed, in plain words. A 422 is the server's generic "The request was refused" (a text it will not search), which says
 *  nothing to the person; any other failure keeps the server's own sentence. */
function searchErrorWords(e: unknown): string {
  if (e instanceof ApiError && e.status === 422) return 'That text cannot be searched. Try fewer or different words.'
  return e instanceof Error && e.message ? e.message : 'The search failed.'
}

/** Server-paged search over GET /api/vault/search. The text is sent `SEARCH_DELAY_MS` after the last keystroke, a new text starts at
 *  page 1, and an answer to an older request never replaces a newer one. The page and the size live in the component (the tree is
 *  not an address): 20 or 50 rows per page. */
export function useVaultSearch(raw: string): VaultSearch {
  const term = raw.slice(0, SEARCH_MAX).trim()
  const [settled, setSettled] = useState('')
  const [answer, setAnswer] = useState<{ query: string; rows: VaultHit[] } | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const list = usePagedList({ total, defaultSize: SEARCH_SIZES[0], sizes: SEARCH_SIZES, mode: 'state', resetOn: [settled] })
  const { begin } = useRequestSequence()
  const sent = useRef({ key: '', term: '' })

  useEffect(() => {
    if (!term) {
      setSettled('')
      return
    }
    const timer = setTimeout(() => setSettled(term), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [term])

  useEffect(() => {
    if (!settled) {
      sent.current = { key: '', term: '' }
      setAnswer(null)
      setTotal(null)
      setBusy(false)
      setError('')
      return
    }
    // a new text always asks for its first page (the page reset lands one render later and must not ask again)
    const offset = sent.current.term === settled ? list.offset : 0
    const key = `${settled}|${offset}|${list.limit}`
    if (key === sent.current.key) return
    sent.current = { key, term: settled }
    const current = begin()
    setBusy(true)
    setError('')
    fetchVaultSearch(settled, offset, list.limit).then(
      (page) => {
        if (!current()) return
        setAnswer({ query: page.query, rows: page.hits })
        setTotal(page.total)
        setBusy(false)
      },
      (e: unknown) => {
        if (!current()) return
        setError(searchErrorWords(e))
        setBusy(false)
      },
    )
  }, [settled, list.offset, list.limit, begin])

  return { active: term !== '', term, answered: answer?.query ?? '', rows: answer?.rows ?? [], busy, error, list }
}
