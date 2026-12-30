/** The Codex device sign-in, as a small state machine (old settings_view.js sign-in flow):
 *
 *    idle → (start) → starting → pending  (show the link + one-time code; poll GET sign-in until it resolves)
 *                                   ↳ signed_in | failed | expired
 *
 *  start()  POST /api/connectors/codex/sign-in  → {id, url, code, expires_in}, then polls GET …/{id} every POLL_MS.
 *  cancel() DELETE …/{id} and back to idle.
 *
 *  The caller shows `phase`, `start`, `code`/`url`, and the terminal `reason`; when `phase` reaches 'signed_in' it should
 *  reload the connectors. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelCodexSignIn, pollCodexSignIn, SIGN_IN_REFUSED, startCodexSignIn } from '../api/connectors'
import { failureWords } from '../api/settings'
import type { SignInStart } from '../api/connectors'

/** How often a pending sign-in is checked (the server throttles its own CLI probe; this is the page's cadence). */
export const POLL_MS = 2500

export type SignInPhase = 'idle' | 'starting' | 'pending' | 'signed_in' | 'failed' | 'expired'

export interface CodexSignIn {
  phase: SignInPhase
  /** the link + one-time code while `phase === 'pending'`; null otherwise. */
  start: SignInStart | null
  /** the sentence for a failure / expiry / refusal, or the preview line; '' otherwise. */
  note: string
  busy: boolean
  begin: () => void
  cancel: () => void
  reset: () => void
}

export function useCodexSignIn(onSignedIn?: () => void): CodexSignIn {
  const [phase, setPhase] = useState<SignInPhase>('idle')
  const [start, setStart] = useState<SignInStart | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const alive = useRef(true)
  const signedCb = useRef(onSignedIn)
  signedCb.current = onSignedIn

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearInterval(timer.current)
      timer.current = null
    }
  }, [])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      stopTimer()
    }
  }, [stopTimer])

  const poll = useCallback(
    (id: string) => {
      stopTimer()
      timer.current = setInterval(() => {
        void pollCodexSignIn(id)
          .then((s) => {
            if (!alive.current || timer.current === null) return
            if (s.state === 'signed_in') {
              stopTimer()
              setPhase('signed_in')
              setStart(null)
              setNote('')
              signedCb.current?.()
            } else if (s.state === 'failed' || s.state === 'expired') {
              stopTimer()
              setPhase(s.state)
              setStart(null)
              setNote(s.reason || (s.state === 'expired' ? 'The one-time code expired. Start again.' : 'The sign-in did not complete.'))
            }
          })
          .catch((err) => {
            if (!alive.current || timer.current === null) return
            stopTimer()
            setPhase('failed')
            setStart(null)
            setNote(failureWords(err, 'The sign-in could not be checked. Start again.', SIGN_IN_REFUSED))
          })
      }, POLL_MS)
    },
    [stopTimer],
  )

  const begin = useCallback(() => {
    stopTimer()
    setBusy(true)
    setPhase('starting')
    setNote('')
    setStart(null)
    void startCodexSignIn()
      .then((s) => {
        if (!alive.current) return
        setStart(s)
        setPhase('pending')
        poll(s.id)
      })
      .catch((err) => {
        if (!alive.current) return
        setPhase('failed')
        setNote(failureWords(err, 'The sign-in could not be started. Try again.', SIGN_IN_REFUSED))
      })
      .finally(() => {
        if (alive.current) setBusy(false)
      })
  }, [poll, stopTimer])

  const cancel = useCallback(() => {
    stopTimer()
    const id = start?.id
    setPhase('idle')
    setStart(null)
    setNote('')
    if (id) void cancelCodexSignIn(id).catch(() => undefined)
  }, [start, stopTimer])

  const reset = useCallback(() => {
    stopTimer()
    setPhase('idle')
    setStart(null)
    setNote('')
  }, [stopTimer])

  return { phase, start, note, busy, begin, cancel, reset }
}
