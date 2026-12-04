import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { ApiError } from '../api/client'
import { AUTO_LABEL, AUTO_VALUE, fetchOutputSettings, optionsFor, pinOutput } from '../api/output'
import type { OutputTypeRow } from '../api/output'

/** "What should we make?" — the per-run output-type pick on the start composer, before the first
 *  message (old output_pick.js). Faithful to the module: the choices ARE the engine's own
 *  `output_types`, "Let the team decide" (auto) first, and a change pins the next run's output.
 *
 *  Scope: when a project is picked, `dept` is that team and the choice is stored for it
 *  (POST /api/output?dept {type}); a 409 means the run has started, so the choice locks with the
 *  old message. With no project picked (`dept === ''`) there is no per-run store yet — the pick is
 *  held locally and handed up via `onChange`, so the org planner starts from it.
 *
 *  LIVE reads GET /api/engine/settings[?dept]; !LIVE shows a small sample synchronously (RULE 1),
 *  opening no network. */
const MOCK_TYPES: OutputTypeRow[] = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
  { name: 'slides', label: 'Slides', form: 'deck', pin: true },
]

const STARTED = 'The team has started; choose before the first message.'
const FAILED = 'That did not work. Try again.'

export function OutputPick({
  dept,
  value,
  onChange,
}: {
  /** the picked project's team, or '' for an org-level new project (held locally). */
  dept: string
  /** the controlled current value ('auto' or a type name). */
  value: string
  /** called with the new value after a successful pin (or immediately when org-level). */
  onChange: (next: string) => void
}): ReactElement {
  const [types, setTypes] = useState<OutputTypeRow[]>(() => (LIVE ? [] : MOCK_TYPES))
  const [note, setNote] = useState('')
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const aliveRef = useRef(true)

  // Read the output types (and the stored current output) for the scope. A dept change re-reads.
  useEffect(() => {
    aliveRef.current = true
    if (!LIVE) {
      setTypes(MOCK_TYPES)
      return () => {
        aliveRef.current = false
      }
    }
    setNote('')
    setLocked(false)
    fetchOutputSettings(dept)
      .then(({ output, types: got }) => {
        if (!aliveRef.current) return
        setTypes(got)
        // adopt the server's current output when the parent is still at the default
        if (output && value === AUTO_VALUE && output !== AUTO_VALUE) onChange(output)
      })
      .catch(() => {
        /* the settings could not be read: keep auto, the list stays {auto} */
      })
    return () => {
      aliveRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept])

  const options = optionsFor(value, types)

  async function choose(next: string): Promise<void> {
    if (busy || locked || next === value) return
    // org-level: no per-run store yet — hold the choice locally for the planner.
    if (!dept.trim() || !LIVE) {
      onChange(next)
      return
    }
    const before = value
    setBusy(true)
    setNote('')
    onChange(next) // optimistic
    try {
      const stored = await pinOutput(dept, next)
      if (aliveRef.current && stored && stored !== next) onChange(stored)
    } catch (err) {
      if (!aliveRef.current) return
      onChange(before)
      if (err instanceof ApiError && err.status === 409) {
        setLocked(true)
        setNote(STARTED)
      } else {
        setNote(err instanceof Error && err.message ? err.message : FAILED)
      }
    } finally {
      if (aliveRef.current) setBusy(false)
    }
  }

  return (
    <div className="outpick">
      <label className="outpick-label" htmlFor="outsel">
        What should we make?
      </label>
      <select
        id="outsel"
        className="outpick-sel"
        value={value}
        disabled={locked || busy}
        aria-describedby="outpick-note"
        onChange={(e) => void choose(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.value === AUTO_VALUE ? AUTO_LABEL : o.label}
          </option>
        ))}
      </select>
      {note && (
        <span className="outpick-note" id="outpick-note" role="status">
          {note}
        </span>
      )}
    </div>
  )
}
