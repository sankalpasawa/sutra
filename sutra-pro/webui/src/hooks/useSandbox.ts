import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { answerNotNow, fetchSandbox, setBypass, startSandboxSetup } from '../api/sandbox'
import type { SandboxInfo } from '../api/sandbox'
import { closedRoom } from '../lib/sandboxRefusal'

/** While a one-time setup runs, the page asks again this often (the setup itself takes a Windows prompt and a few minutes). */
export const SETUP_POLL_MS = 2000

export interface UseSandbox {
  /** null until the first read answers, and after a read that failed. */
  info: SandboxInfo | null
  /** the first read has answered (well or not): nothing is drawn before it, so nothing jumps. */
  loaded: boolean
  /** a click is being answered. */
  busy: boolean
  /** a refusal or a failed read of a click, in the server's own words ('' when there is none). */
  note: string
  /** "Set up the sandbox": the explicit click. Exactly one POST; the server asks Windows for permission once. */
  setup: () => Promise<void>
  /** "Check again": ask srt-win again. */
  check: () => Promise<void>
  /** "Not now": the server keeps it. */
  notNow: () => Promise<void>
  /** The owner's switch "run without the sandbox" (D574): `true` only after the confirmation dialog's "Yes" (one PUT with the explicit confirm), `false` is the one click "Turn it off". */
  bypass: (on: boolean) => Promise<void>
}

const words = (e: unknown, fallback: string): string => (e instanceof ApiError && e.message.trim() ? closedRoom(e.message) : fallback)

/** The sandbox's live state for a card or a question: one read on mount, then a read every SETUP_POLL_MS while a setup runs (whoever started it). `away`: a window that
 *  asks about the room is open; when it closes, the room is read again. */
export function useSandbox(away = false): UseSandbox {
  const [info, setInfo] = useState<SandboxInfo | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const alive = useRef(true)

  useEffect(() => {
    if (away) return undefined
    alive.current = true
    fetchSandbox()
      .then((got) => {
        if (alive.current) setInfo(got)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive.current) setLoaded(true)
      })
    return () => {
      alive.current = false
    }
  }, [away])

  const running = info?.setup.phase === 'running'
  useEffect(() => {
    if (!running || away) return undefined
    const timer = setTimeout(() => {
      fetchSandbox()
        .then((got) => {
          if (alive.current) setInfo(got)
        })
        .catch(() => undefined)
    }, SETUP_POLL_MS)
    return () => clearTimeout(timer)
  }, [running, away, info])

  const act = useCallback(async (run: () => Promise<SandboxInfo>, fallback: string): Promise<void> => {
    setBusy(true)
    setNote('')
    try {
      const got = await run()
      if (alive.current) setInfo(got)
    } catch (e) {
      if (alive.current) setNote(words(e, fallback))
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [])

  return {
    info,
    loaded,
    busy,
    note,
    setup: useCallback(() => act(startSandboxSetup, 'The set-up of the closed room could not be started. Try again.'), [act]),
    check: useCallback(() => act(() => fetchSandbox(true), 'The closed room could not be checked. Try again.'), [act]),
    notNow: useCallback(() => act(answerNotNow, 'Your answer could not be kept. It will be asked again.'), [act]),
    bypass: useCallback(
      (on: boolean) => act(() => setBypass(on), on ? 'The switch could not be turned on. Try again.' : 'The switch could not be turned off. Try again.'),
      [act],
    ),
  }
}
