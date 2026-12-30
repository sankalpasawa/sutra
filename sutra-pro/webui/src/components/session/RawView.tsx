import { memo, useMemo } from 'react'
import type { ReactElement } from 'react'
import type { MarkPart } from '../../api/rawchat'
import type { TranscriptEvent } from '../../api/sessionFeed'
import { useDisclosureSet } from '../../hooks/useDisclosure'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { clockSeconds } from '../../lib/when'
import { rawLabel } from './sessionModel'

/** What is made of an event once: its one-line JSON and the same in lower case (what a case-insensitive search reads). An event is
 *  a record that is replaced, never changed, so it is the key; a record that leaves the list leaves the cache with it. */
const made = new WeakMap<TranscriptEvent, { line: string; lower: string | null }>()

function madeOf(ev: TranscriptEvent): { line: string; lower: string | null } {
  let m = made.get(ev)
  if (!m) {
    m = { line: JSON.stringify(ev.raw) ?? '', lower: null }
    made.set(ev, m)
  }
  return m
}

/** The one-line JSON of an event's record: what a row shows, what Copy copies, what search reads. Made once per event. */
export function rawLine(ev: TranscriptEvent): string {
  return madeOf(ev).line
}

/** How many times `needle` (case-insensitive, trimmed, as `countMatches` reads it) is in the row of one event; the lower-cased row is
 *  made once per event, so a keystroke in the search box does not lower-case every row again. */
function matchesIn(ev: TranscriptEvent, needle: string): number {
  const want = needle.trim().toLowerCase()
  if (!want) return 0
  const m = madeOf(ev)
  m.lower ??= m.line.toLowerCase()
  let k = 0
  for (let i = m.lower.indexOf(want); i >= 0; i = m.lower.indexOf(want, i + want.length)) k += 1
  return k
}

/** The row of one event split into plain and matched parts for highlighting: what `markParts` makes of its line, read from the
 *  lower-cased row that is made once per event. */
export function markedParts(ev: TranscriptEvent, needle: string): MarkPart[] {
  const m = madeOf(ev)
  const n = needle.trim()
  if (!n) return [{ mark: false, text: m.line }]
  m.lower ??= m.line.toLowerCase()
  const want = n.toLowerCase()
  const parts: MarkPart[] = []
  let at = 0
  for (let i = m.lower.indexOf(want); i >= 0; i = m.lower.indexOf(want, at)) {
    if (i > at) parts.push({ mark: false, text: m.line.slice(at, i) })
    parts.push({ mark: true, text: m.line.slice(i, i + n.length) })
    at = i + n.length
  }
  if (at < m.line.length) parts.push({ mark: false, text: m.line.slice(at) })
  return parts
}

/** How many times `needle` is in the rows (the compact line of each). */
export function matchTotal(events: TranscriptEvent[], needle: string): number {
  return events.reduce((sum, ev) => sum + matchesIn(ev, needle), 0)
}

const BLOB_NOTE = '(the prompt as sent; it repeats the conversation)'

/** "Withheld: 194 api-request-blob, 2 other-type (the prompt as sent; it repeats the conversation)"; '' when nothing was withheld. */
export function withheldText(skipped: Record<string, number>): string {
  const entries = Object.entries(skipped).filter(([, n]) => n > 0)
  if (entries.length === 0) return ''
  const list = entries.map(([type, n]) => `${n} ${type}`).join(', ')
  return `Withheld: ${list}${skipped['api-request-blob'] > 0 ? ` ${BLOB_NOTE}` : ''}`
}

function Marked({ ev, needle, base, active }: { ev: TranscriptEvent; needle: string; base: number; active: number }): ReactElement {
  let at = base
  return (
    <>
      {markedParts(ev, needle).map((part, i) => {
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
export const RawView = memo(function RawView({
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
    return events.map((ev) => {
      const start = sum
      sum += matchesIn(ev, needle)
      return start
    })
  }, [events, needle])

  return (
    <div className={`as-raw${wrap ? ' as-wrap' : ''}`} role="list" aria-label="Every event of the session">
      {events.map((ev, i) => {
        const key = String(ev.off)
        const isOpen = open.isOpen(key)
        const panelId = `as-raw-${key}`
        const time = clockSeconds(ev.ts)
        return (
          <div key={key} className={`as-raw-row${isOpen ? ' is-open' : ''}`} role="listitem" data-event-row data-off={ev.off}>
            <button type="button" className="as-raw-head" aria-expanded={isOpen} aria-controls={panelId} onClick={() => open.toggle(key)}>
              <span className="as-chev" aria-hidden="true">
                <Icon name="right" size={14} />
              </span>
              <span className="as-raw-n as-num">#{i + 1}</span>
              <span className="as-raw-time as-num">{time === '' ? '--:--:--' : time}</span>
              <span className="as-raw-type k-ell" title={rawLabel(ev)}>
                {rawLabel(ev)}
              </span>
              <span className="as-raw-json">
                <Marked ev={ev} needle={needle} base={bases[i]} active={active} />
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
              <pre id={panelId} className="as-code as-raw-pretty">
                {JSON.stringify(ev.raw, null, 2)}
              </pre>
            )}
          </div>
        )
      })}
    </div>
  )
})
