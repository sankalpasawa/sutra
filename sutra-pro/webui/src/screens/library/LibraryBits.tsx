import { useCallback, useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import type { MadeBy } from '../../api/libraryItems'
import { SEARCH_DELAY_MS, SEARCH_MAX, addressOf, libraryParams } from './libraryParams'

/** How the library fills, for templates AND skills (deck 10): reuse first, create last. Closed on mount; the three steps are numbered and coloured
 *  (1 Reuse green, 2 Extend blue, 3 Create amber). `children` is a line about what this tab lists. */
export function LibraryHow({ children }: { children?: ReactNode }): ReactElement {
  const steps: ReadonlyArray<{ tone: 'reuse' | 'extend' | 'create'; name: string; text: string }> = [
    { tone: 'reuse', name: 'Reuse', text: 'A job needs a shape or a rule. If one in the library already fits, the agent takes it as-is.' },
    { tone: 'extend', name: 'Extend', text: 'Close but not exact? It copies the nearest one and adds only what’s missing — the original stays intact.' },
    { tone: 'create', name: 'Create', text: 'Nothing fits? It writes a new one from the generic base, checks it, and saves it as v1.' },
  ]
  return (
    <Disclosure title="How the library works">
      <ol className="lib-how">
        {steps.map((s, i) => (
          <li key={s.tone}>
            <span className={`lib-step ${s.tone}`} aria-hidden="true">
              {i + 1}
            </span>
            <span className="lib-how-text">
              <b>{s.name}</b> {s.text}
            </span>
          </li>
        ))}
      </ol>
      <p className="lib-how-tag">Templates and skills fill the library the same way — reuse first, create last.</p>
      {children && <p className="lib-how-tag">{children}</p>}
    </Disclosure>
  )
}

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
