import { useCallback, useState } from 'react'
import { ApiError } from '../../api/client'

/** The words of a failed control write (project_page.js `errorWords`). */
export function controlError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'Sutra could not be reached. Check that it is still open.'
    const m = e.message?.trim()
    return m && m.length < 200 ? m : 'That did not work. Try again.'
  }
  if (e instanceof Error && e.message.trim() && e.message.length < 200) return e.message.trim()
  return 'That did not work. Try again.'
}

export interface Control {
  /** The key of the button that is sending, or null. */
  busy: string | null
  error: string
  /** Run one control write: disable its button, clear the error, then on success reload. */
  run: (key: string, fn: () => Promise<unknown>, after?: () => void) => void
}

/** Shared state for the project page's owner answers: one in-flight write at a time, an honest
 *  error, and a reload once it lands. */
export function useControl(reload: () => void): Control {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const run = useCallback(
    (key: string, fn: () => Promise<unknown>, after?: () => void) => {
      setBusy(key)
      setError('')
      fn()
        .then(() => {
          setBusy(null)
          after?.()
          reload()
        })
        .catch((e: unknown) => {
          setBusy(null)
          setError(controlError(e))
          // a question that was answered or ended meanwhile: re-read so no stale card lingers
          after?.()
        })
    },
    [reload],
  )
  return { busy, error, run }
}
