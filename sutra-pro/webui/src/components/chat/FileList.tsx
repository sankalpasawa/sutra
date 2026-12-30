import { useState } from 'react'
import type { ReactElement } from 'react'
import { fileSize } from '../../lib/words'
import { Button } from '../ui/Button'

/** So many files stand in a box; the others come with a press, and scroll in their place, so that Send stays in the window. */
const FIRST = 6

export interface FileRow {
  size: number
  /** It cannot go along: the line that stands for the others is red as well. */
  bad?: boolean
  /** Its `<li>`, with a key. */
  row: ReactElement
}

/** The files that go with what is written in a box: the first few, then "and 194 more, 31 KB", and one press that takes all of them out (not where `onClear` is missing: they are in the project already). */
export function FileList({ files, className, busy, onClear }: { files: readonly FileRow[]; className: string; busy?: boolean; onClear?: () => void }): ReactElement | null {
  const [open, setOpen] = useState(false)
  if (files.length === 0) return null
  const many = files.length > FIRST + 1 // one more is no line of its own
  // those that cannot go come first, so that their reason is seen
  const all = many ? [...files.filter((f) => f.bad), ...files.filter((f) => !f.bad)] : files, rest = all.slice(FIRST)
  return (
    <>
      <ul className={many && open ? `${className} open` : className} aria-label="Files that go with it">
        {(many && !open ? all.slice(0, FIRST) : all).map((f) => f.row)}
      </ul>
      {many && (
        <div className="k-row fl-more">
          <Button small look="ghost" icon={open ? undefined : 'down'} className={!open && rest.some((f) => f.bad) ? 'k-bad' : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Show fewer' : `and ${rest.length.toLocaleString('en-US')} more, ${fileSize(rest.reduce((sum, f) => sum + f.size, 0))}`}
          </Button>
          {onClear && (
            <Button small look="ghost" disabled={busy} onClick={onClear}>
              Take all out
            </Button>
          )}
        </div>
      )}
    </>
  )
}
