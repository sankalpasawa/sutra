import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import type { MadeBy } from '../../api/libraryItems'
import { SEARCH_DELAY_MS, SEARCH_MAX, addressOf, libraryParams } from './libraryParams'

/** Put the settled search text in the address (replacing the entry, so Back does not walk through every word) and start at page 1. */
export function useCommitSearch(): (text: string) => void {
  const [params, setParams] = useSearchParams()
  return useCallback(
    (text: string): void => setParams(libraryParams({ ...addressOf(params), q: text || undefined }), { replace: true }),
    [params, setParams],
  )
}

/** The tab's search box. It shows what the person types at once and tells the screen `SEARCH_DELAY_MS` after the last keystroke
 *  (the screen then puts it in the address). `value` is the text the address holds: when it changes from outside (Back), the box follows. */
export function LibrarySearch({
  label,
  value,
  onCommit,
}: {
  /** What is searched, lower case: "templates". The input is named "Search templates". */
  label: string
  value: string
  onCommit: (q: string) => void
}): ReactElement {
  const [text, setText] = useState(value)

  useEffect(() => {
    setText((now) => (now.trim() === value ? now : value))
  }, [value])

  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onCommit(text.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text, value, onCommit])

  return (
    <div className="lib-search lib-search-inline">
      <Icon name="search" size={16} />
      <input
        type="search"
        value={text}
        maxLength={SEARCH_MAX}
        onChange={(e) => setText(e.target.value)}
        placeholder={`Search ${label}`}
        aria-label={`Search ${label}`}
      />
    </div>
  )
}

/** Who made an item: "Run <id>" in mono, one line, the whole id in the tooltip. Nothing for a built-in: `mapTemplate` keeps a maker only for an agent-made template. */
export function Maker({ by }: { by: MadeBy | null }): ReactElement | null {
  if (!by) return null
  const full = [`Run ${by.run}`, by.workflow ? `workflow ${by.workflow}` : '', by.date ?? ''].filter(Boolean).join(' · ')
  return (
    <span className="by mono trunc" title={full}>
      Run {by.run}
    </span>
  )
}
