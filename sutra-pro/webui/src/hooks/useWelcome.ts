import { useCallback, useEffect, useState } from 'react'
import { acknowledgeWelcome, fetchWelcome } from '../api/welcome'
import type { WelcomeFacts } from '../api/welcome'

/** The state of the first-run welcome. It reads GET /api/ops/welcome and shows the window only when
 *  the owner has not pressed "Start" in it yet and there are facts. "Start" is kept on the server
 *  (POST /api/ops/welcome/seen); "Show this again next time" closes it until the app is opened
 *  again and writes nothing on the server. An unreadable answer shows no card. */
export interface UseWelcome {
  /** the facts to show, or null when the card should not show (seen, unreadable, or dismissed). */
  facts: WelcomeFacts | null
  /** "Start": kept on the server, closed for good. */
  gotIt: () => void
  /** "Show this again next time", and the cross: closed until the app is opened again. */
  notNow: () => void
}

/** The browser forgets it with the window, so the next launch shows the card again. */
const LATER = 'sutra.welcome.later'
/** Somebody has begun to write: the window would take the rest of the words. It comes the next time that Start is opened. */
const writes = (): boolean => {
  const at = document.activeElement
  return (at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement) && at.value !== ''
}

export function useWelcome(): UseWelcome {
  const [facts, setFacts] = useState<WelcomeFacts | null>(null)

  useEffect(() => {
    if (sessionStorage.getItem(LATER)) return
    let alive = true
    fetchWelcome()
      .then((state) => {
        if (alive && !state.seen && state.facts && !writes()) setFacts(state.facts)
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

  const notNow = useCallback(() => {
    setFacts(null)
    sessionStorage.setItem(LATER, '1')
  }, [])

  return { facts, gotIt, notNow }
}
