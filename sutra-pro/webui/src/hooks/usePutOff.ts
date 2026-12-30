import { useState } from 'react'
import { isNew } from '../components/chat/Composer'
import type { DraftSeed } from '../components/chat/Composer'

/** Which of the open questions stand at the foot of a chat, in the place of its message box, and which are put off and leave the box there. You put one
 *  off with Later. All of them are put off when one arrives while you write, so that the box stays under your hands, and when a press elsewhere on the page
 *  begins a sentence for the box (`seed`). `back` brings them to the foot again. */
export function usePutOff<K extends string | number>(open: readonly K[], seed: DraftSeed | null): { waiting: K[]; later: (key: K) => void; back: () => void; onWriting: (on: boolean) => void } {
  const [off, setOff] = useState<ReadonlySet<K>>(new Set())
  const [writing, onWriting] = useState(false)
  const waiting = open.filter((k) => !off.has(k))
  const put = (keys: readonly K[]): void => setOff((was) => new Set([...was, ...keys]))
  // while this is drawn and not after it: the box would be gone for a moment, and the cursor with it
  if (waiting.length > 0 && (writing || (seed && isNew(seed)))) put(waiting)
  return {
    waiting,
    later: (key) => put([key]),
    back: () => {
      setOff(new Set())
      onWriting(false)
    },
    onWriting,
  }
}
