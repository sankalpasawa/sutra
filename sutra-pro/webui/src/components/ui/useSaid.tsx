import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Toast } from './Toast'

const FOR_MS = 4000

/** Says one line at the foot of the window for a moment: what a press came to, when nothing else on the page shows it. */
export function useSaid(): { said: ReactElement | null; say: (text: string) => void } {
  const [line, setLine] = useState<{ text: string } | null>(null)
  useEffect(() => {
    if (!line) return
    const t = setTimeout(() => setLine(null), FOR_MS)
    return () => clearTimeout(t)
  }, [line])
  return { said: line && <Toast text={line.text} />, say: (text) => setLine({ text }) }
}
