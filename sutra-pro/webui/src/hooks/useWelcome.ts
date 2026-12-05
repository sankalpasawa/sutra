import { useCallback, useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { acknowledgeWelcome, fetchWelcome } from '../api/welcome'
import type { WelcomeFacts } from '../api/welcome'

/** The first-run welcome card's state (old welcome.js start). LIVE reads GET /api/ops/welcome and
 *  shows the card only when the owner has not said "Got it" and there are facts. "Got it" stores the
 *  acknowledgement on the server (POST /api/ops/welcome/seen); "Not now" hides it for this load only,
 *  writing nothing. In vite dev / tests (!LIVE) the card is treated as already seen — it opens no
 *  network and never covers the other screens. */
export interface UseWelcome {
  /** the facts to show, or null when the card should not show (seen, unreadable, or dismissed). */
  facts: WelcomeFacts | null
  /** "Got it": store the acknowledgement and close for good. */
  gotIt: () => void
  /** "Not now": close for this page load only. */
  notNow: () => void
}

export function useWelcome(): UseWelcome {
  const [facts, setFacts] = useState<WelcomeFacts | null>(null)

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    fetchWelcome()
      .then((state) => {
        if (alive && !state.seen && state.facts) setFacts(state.facts)
      })
      .catch(() => {
        /* a card must never break the page */
      })
    return () => {
      alive = false
    }
  }, [])

  const gotIt = useCallback(() => {
    setFacts(null)
    void acknowledgeWelcome() // the card closes either way; the write is best-effort
  }, [])

  const notNow = useCallback(() => setFacts(null), [])

  return { facts, gotIt, notNow }
}
