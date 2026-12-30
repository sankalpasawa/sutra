import { useSyncExternalStore } from 'react'

/** Whether the server of the app answers. `client.ts` tells how every request went. After the first one without an answer the server is asked on its own until it
 *  says something again; once it was silent for SILENT_MS it counts as gone, since that first request. */
const BEAT_MS = 3000
const SILENT_MS = 5000

let first = 0 // when the first request without an answer was made; 0: it answers
let gone = 0
let beat: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()
const tell = (since: number): void => {
  if (gone === since) return
  gone = since
  listeners.forEach((listener) => listener())
}

export function answered(): void {
  if (!first) return
  first = 0
  if (beat) clearTimeout(beat)
  beat = null
  tell(0)
}

export function unanswered(): void {
  const now = Date.now()
  first ||= now
  if (now - first >= SILENT_MS) tell(first)
  if (listeners.size > 0) beat ??= setTimeout(ask, BEAT_MS)
}

function ask(): void {
  beat = null
  fetch('/api/health').then(answered, unanswered)
}

/** Since when the server gives no answer (Unix milliseconds); 0 while it does. */
export const useSilence = (): number =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => gone,
  )
