import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'

/** A text button that copies `value` to the clipboard and says so ("Copied" / "Copy failed") for a moment, on screen and (polite live
 *  region) to a screen reader.
 *  Moved from screens/RawChatScreen.tsx (the old copy goes with the Raw AI chat rebuild). `text` is the idle label
 *  (default "Copy"); `ariaLabel` replaces the generated "Copy the <label>" name when the visible text says more. */
export function CopyButton({
  label,
  value,
  text = 'Copy',
  ariaLabel,
  className = 'cp-btn',
}: {
  label: string
  value: string
  text?: string
  ariaLabel?: string
  className?: string
}): ReactElement {
  const [said, setSaid] = useState<'' | 'ok' | 'fail'>('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const copy = (): void => {
    const done = (ok: boolean): void => {
      setSaid(ok ? 'ok' : 'fail')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setSaid(''), 1400)
    }
    try {
      navigator.clipboard.writeText(value).then(
        () => done(true),
        () => done(false),
      )
    } catch {
      done(false)
    }
  }
  return (
    <>
      <button type="button" className={className} onClick={copy} aria-label={ariaLabel ?? `Copy the ${label.toLowerCase()}`}>
        {said === 'ok' ? 'Copied' : said === 'fail' ? 'Copy failed' : text}
      </button>
      {/* the button's name (aria-label) hides its visible words from a screen reader, so the result is said here: a failed copy is
          never silent. The region is in the page before it has anything to say, which is what makes a reader announce a change. */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {said === 'ok' ? 'Copied' : said === 'fail' ? 'Copy failed' : ''}
      </span>
    </>
  )
}
