import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { errorWords } from '../../api/client'
import { emptyBox, useKept } from '../../lib/keptRequest'
import type { Put } from '../../lib/keptRequest'
import { useGate } from '../../hooks/useGate'
import { useRequestFiles } from './useRequestFiles'
import type { RequestFiles } from './useRequestFiles'

/** The box of `project` ('' for none) and the way its request goes out, with at most `most` files. All of it outlives the page (lib/keptRequest), but not a
 *  refusal that was read: it may not be true any more on the next visit. */
export function useRequest(project: string, most?: number): {
  text: string
  setText: Put<string>
  usd: number | null
  setUsd: Put<number | null>
  files: RequestFiles
  /** It is being checked, or it is on its way. */
  busy: boolean
  /** Why it did not go. */
  error: string
  setError: Put<string>
  /** Asks for what must be there first (with `asks`), then `out` sends it. True once it is out, and the box is empty; when `out` throws, its words stand
   *  under the box and everything is still in it. */
  send: (out: () => Promise<void>, asks?: boolean) => Promise<boolean>
  /** The window that asks for what is missing. */
  gate: ReactElement | null
} {
  const [text, setText] = useKept(project, 'text', '')
  const [usd, setUsd] = useKept<number | null>(project, 'usd', null)
  const [going, setGoing] = useKept(project, 'going', false)
  const [error, setError] = useKept(project, 'error', '')
  const [asking, setAsking] = useState(false) // only as long as the page: its window goes with it
  const files = useRequestFiles(project, most)
  const read = useRef('')
  useEffect(() => void (read.current = error), [error])
  useEffect(() => () => setError((now) => (now === read.current ? '' : now)), [setError])
  const { pass, gate } = useGate()

  async function send(out: () => Promise<void>, asks = true): Promise<boolean> {
    if (going || asking) return false
    setError('')
    setAsking(true)
    const go = !asks || (await pass())
    setAsking(false)
    if (!go) return false
    setGoing(true)
    try {
      await out()
    } catch (err) {
      setError(errorWords(err))
      setGoing(false)
      return false
    }
    emptyBox(project)
    return true
  }
  return { text, setText, usd, setUsd, files, busy: going || asking, error, setError, send, gate }
}
