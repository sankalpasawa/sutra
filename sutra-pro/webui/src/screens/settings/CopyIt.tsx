import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Button } from '../../components/ui/Button'
import type { Look } from '../../components/ui/Button'

/** A button that copies a text and says so in its own words for a moment. */
export function CopyIt({ children, text, look = 'ghost' }: { children: string; text: string; look?: Look }): ReactElement {
  const [said, setSaid] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const copy = async (): Promise<void> => {
    let words = 'Copied'
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      words = 'It could not be copied'
    }
    setSaid(words)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaid(''), 1600)
  }
  return (
    <Button look={look} icon={said === 'Copied' ? 'check' : 'copy'} onClick={() => void copy()}>
      <span aria-live="polite">{said || children}</span>
    </Button>
  )
}
