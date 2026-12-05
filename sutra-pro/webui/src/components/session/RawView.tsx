import { useMemo } from 'react'
import type { ReactElement } from 'react'
import { countMatches, markParts } from '../../api/rawchat'
import type { TranscriptEvent } from '../../api/sessionFeed'
import { useDisclosureSet } from '../../hooks/useDisclosure'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { fmtClock } from './format'
import { rawLabel } from './sessionModel'

/** The one-line JSON of an event's record: what a row shows, what Copy copies, what search reads. */
export function rawLine(ev: TranscriptEvent): string {
  return JSON.stringify(ev.raw) ?? ''
}

/** How many times `needle` is in the rows (the compact line of each). */
export function matchTotal(events: TranscriptEvent[], needle: string): number {
  return events.reduce((sum, ev) => sum + countMatches(rawLine(ev), needle), 0)
}

const BLOB_NOTE = '(the prompt as sent; it repeats the conversation)'

/** "Withheld: 194 api-request-blob, 2 other-type (the prompt as sent; it repeats the conversation)"; '' when nothing was withheld. */
export function withheldText(skipped: Record<string, number>): string {
  const entries = Object.entries(skipped).filter(([, n]) => n > 0)
  if (entries.length === 0) return ''
  const list = entries.map(([type, n]) => `${n} ${type}`).join(', ')
  return `Withheld: ${list}${skipped['api-request-blob'] > 0 ? ` ${BLOB_NOTE}` : ''}`
}

function Marked({ text, needle, base, active }: { text: string; needle: string; base: number; active: number }): ReactElement {
  let at = base
  return (
    <>
      {markParts(text, needle).map((part, i) => {
        if (!part.mark) return <span key={i}>{part.text}</span>
        const index = at
        at += 1
        return (
          <mark key={i} className={`as-mark${index === active ? ' as-mark-active' : ''}`} data-match={index}>
            {part.text}
          </mark>
        )
      })}
    </>
  )
}

/** Every loaded event, one row each: `#n  time  type/subtype  one-line JSON`. A row opens (click or Enter) to its pretty JSON. */
export function RawView({
  events,
  needle,
  active,
  wrap,
}: {
  events: TranscriptEvent[]
  needle: string
  /** the match that is current (0-based, across all rows) */
  active: number
  wrap: boolean
}): ReactElement {
  const open = useDisclosureSet()
  const lines = useMemo(() => events.map(rawLine), [events])
  const bases = useMemo(() => {
    let sum = 0
    return lines.map((line) => {
      const start = sum
      sum += countMatches(line, needle)
      return start
    })
  }, [lines, needle])

  return (
    <div className={`as-raw${wrap ? ' as-wrap' : ''}`} role="list" aria-label="Every event of the session">
      {events.map((ev, i) => {
        const key = String(ev.off)
        const isOpen = open.isOpen(key)
        const panelId = `as-raw-${key}`
        const time = fmtClock(ev.ts)
        return (
          <div key={key} className={`as-row as-raw-row${isOpen ? ' is-open' : ''}`} role="listitem" data-event-row data-off={ev.off}>
            <button type="button" className="as-raw-head" aria-expanded={isOpen} aria-controls={panelId} onClick={() => open.toggle(key)}>
              <span className="as-chev" aria-hidden="true">
                <Icon name="chevron" size={14} />
              </span>
              <span className="as-raw-n as-num">#{i + 1}</span>
              <span className="as-raw-time as-num">{time === '' ? '--:--:--' : time}</span>
              <span className="as-raw-type trunc" title={rawLabel(ev)}>
                {rawLabel(ev)}
              </span>
              <span className="as-raw-json">
                <Marked text={lines[i]} needle={needle} base={bases[i]} active={active} />
              </span>
            </button>
            <span className="as-end">
              {ev.cut && (
                <span className="as-cut" title="A long text in this event was cut by the server">
                  cut
                </span>
              )}
              <CopyButton label={`event ${i + 1}`} value={lines[i]} />
            </span>
            {isOpen && (
              <pre id={panelId} className="as-pre as-raw-pretty">
                {JSON.stringify(ev.raw, null, 2)}
              </pre>
            )}
          </div>
        )
      })}
    </div>
  )
}
