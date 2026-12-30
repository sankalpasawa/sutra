/** The Set-up-a-model group's state (D685): ONE read of GET /api/connectors/setup, repeated every POLL_MS while any install runs, so the page shows what
 *  the server's jobs are doing even for an install this page did not start (another window, a reload), and the pills flip as soon as a step has
 *  finished. When the last running job ends the CLIs are asked once more (refresh), so "Ready" is what they said, not what the job claimed. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSetup, startInstall, stopJob } from '../api/cliSetup'
import type { SetupProvider, SetupStatus } from '../api/cliSetup'
import { failureWords } from '../api/settings'

export const POLL_MS = 1500
const MAX_MISSES = 4

export interface CliSetupState {
  status: SetupStatus | null
  failed: boolean
  /** true while the server has any install running */
  running: boolean
  note: string
  busy: boolean
  begin: (p: SetupProvider) => void
  stop: (jobId: string) => void
  /** Looks for the programs again; null when that could not be read. */
  recheck: () => Promise<SetupStatus | null>
}

const REFUSED: Partial<Record<number, string>> = {
  409: 'That is already being set up, or the app runs offline.',
  422: 'That cannot be installed from here.',
}
const anyRunning = (s: SetupStatus | null): boolean => !!s?.providers.some((p) => p.job?.state === 'running')

export function useCliSetup(): CliSetupState {
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [lost, setLost] = useState(false)
  const alive = useRef(true)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const misses = useRef(0)
  const wasRunning = useRef(false)

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearInterval(timer.current)
    timer.current = null
  }, [])

  const read = useCallback(async (refresh: boolean): Promise<SetupStatus | null> => {
    try {
      const s = await fetchSetup(refresh)
      if (!alive.current) return null
      misses.current = 0
      setLost(false)
      setStatus(s)
      setFailed(false)
      return s
    } catch {
      if (alive.current) {
        misses.current += 1
        setFailed(true)
      }
      return null
    }
  }, [])

  const poll = useCallback(() => {
    if (timer.current !== null) return
    timer.current = setInterval(() => {
      void read(false).then((s) => {
        if (!alive.current) return
        if (s === null && misses.current >= MAX_MISSES) {
          stopTimer() // the server is gone (restarted?): one failed read is a blip, four are not
          wasRunning.current = false
          setLost(true)
          setNote('The app lost sight of the set-up. Open the menu of the model and press “Look for it again”.')
          return
        }
        if (s && !anyRunning(s)) {
          stopTimer()
          if (wasRunning.current) {
            wasRunning.current = false
            void read(true) // the CLIs themselves say whether it is ready
          }
        }
      })
    }, POLL_MS)
  }, [read, stopTimer])

  const adopt = useCallback(
    (s: SetupStatus | null) => {
      if (s && anyRunning(s)) {
        wasRunning.current = true
        poll()
      }
    },
    [poll],
  )

  useEffect(() => {
    alive.current = true
    void read(true).then(adopt)
    return () => {
      alive.current = false
      stopTimer()
    }
  }, [read, adopt, stopTimer])

  const begin = useCallback(
    (p: SetupProvider) => {
      setBusy(true)
      setNote('')
      void startInstall(p)
        .then(() => read(false))
        .then((s) => {
          wasRunning.current = true
          poll()
          return s
        })
        .catch((err) => alive.current && setNote(failureWords(err, 'The install could not be started. Try again.', REFUSED)))
        .finally(() => alive.current && setBusy(false))
    },
    [read, poll],
  )

  const stop = useCallback((jobId: string) => void stopJob(jobId).catch(() => undefined), [])

  const recheck = useCallback(() => {
    setNote('')
    return read(true).then((s) => {
      adopt(s)
      return s
    })
  }, [read, adopt])

  return { status, failed, running: anyRunning(status) && !lost, note, busy, begin, stop, recheck }
}
