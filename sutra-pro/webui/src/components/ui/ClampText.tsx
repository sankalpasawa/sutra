import { useId, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'

/** Longer than this many characters, or holding this many line breaks, a block
 *  of text is collapsed behind "Show more". Deterministic on purpose (no
 *  measuring), so it behaves the same in jsdom, in print and on first paint. */
const MAX_CHARS = 280
const MAX_BREAKS = 5

/** Text of N or more line breaks is N + 1 lines, more than a block of N lines shows: so a clamp longer than 5 lines
 *  collapses by its own line count, not at 5 breaks (a prompt of 6 lines is not hidden behind a 8-line clamp). */
function isLong(text: string, lines: number): boolean {
  if (text.length > MAX_CHARS) return true
  const limit = Math.max(MAX_BREAKS, lines)
  let breaks = 0
  for (const ch of text) if (ch === '\n') breaks += 1
  return breaks >= limit
}

/** A long paragraph (a team's question, a raw message) that collapses to N
 *  lines with a Show more / Show less button. Short text renders plainly with
 *  no button. `children`, when given, is what is drawn (for example rendered
 *  markdown); `text` still decides whether to collapse. */
export function ClampText({
  text,
  lines = 5,
  className,
  children,
}: {
  text: string
  lines?: 2 | 3 | 5 | 8
  className?: string
  children?: ReactNode
}): ReactElement {
  const [open, setOpen] = useState(false)
  const id = useId()
  const long = isLong(text, lines)
  const clamped = long && !open
  const cls = [className, clamped ? `clamp-${lines}` : ''].filter(Boolean).join(' ')
  return (
    <div className="clamp-text">
      <div id={id} className={cls || undefined} data-clamped={clamped ? 'true' : 'false'}>
        {children ?? text}
      </div>
      {long && (
        <button
          type="button"
          className="clamp-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
