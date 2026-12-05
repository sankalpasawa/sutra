import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { ApiError } from '../api/client'
import { AUTO_LABEL, AUTO_VALUE, fetchOutputSettings, labelOf, optionsFor, pinOutput } from '../api/output'
import type { OutputTypeRow } from '../api/output'
import '../styles/start-home.css'

/** "What should we make?" — the per-run output-type pick on the start composer, before the first
 *  message (old output_pick.js). Faithful to the module: the choices ARE the engine's own
 *  `output_types`, "Let the team decide" (auto) first, and a change pins the next run's output.
 *
 *  The pick is NOT local state. Every path ends at the engine:
 *
 *    - a project is picked (`dept` is its team): a change POSTs /api/output?dept {type}
 *      (sutra_app/engine/api/commands.py ROUTES :39, set_output :155-163, views.output :1078-1083),
 *      which writes `page.next_settings.J2_OUTPUT` — what the run POST /api/say?dept starts then
 *      makes. The select shows the engine's echo, never the optimistic guess.
 *    - no project is picked (`dept === ''`): there is no per-run store — POST /api/output needs a
 *      team (engine/api/ctx.py dept_dependency :98-118 refuses an empty one). D517: the owner's pick
 *      rides the brief itself (POST /api/projects or POST /api/chats/cs_org/messages `output`), and
 *      the planner gives it to EVERY step the brief fans out to. The parent holds that pick
 *      (`picked`, set through `onPick` only by the owner's own change, never by the default this
 *      read shows) and the note says exactly what will be sent, so the owner is never shown a
 *      choice that quietly does nothing. The choice is also HELD and pinned the moment a project is
 *      picked instead, against that team, before anything is sent.
 *    - 409 (`set_output` refuses once `current_ref` is not None, commands.py:157): the team has
 *      started, so the select locks, says so, and re-reads GET /api/engine/settings?dept to show
 *      what the run is really making instead of putting a guess back.
 *
 *  LIVE reads GET /api/engine/settings[?dept] (settings.py:177-182; `dept` is optional, so the
 *  org-level read returns the same `output_types` with the global `effective.output`); !LIVE shows
 *  a small sample synchronously (RULE 1), opening no network. */
const MOCK_TYPES: OutputTypeRow[] = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
  { name: 'slides', label: 'Slides', form: 'deck', pin: true },
]

const STARTED = 'The team has started; choose before the first message.'
const FAILED = 'That did not work. Try again.'
/** No project is picked (D517): what the brief will carry, said plainly. */
const NOT_SENT = "Not sent with this request: each step uses its team's own setting, or the planner chooses."
const sentNote = (label: string): string =>
  `Sent with this request: every step makes a ${label}. Pick a project first and it is stored on the project you pick instead.`

export function OutputPick({
  dept,
  value,
  onChange,
  onPending,
  picked = null,
  onPick,
}: {
  /** the picked project's team, or '' for an org-level new project (the choice is held). */
  dept: string
  /** the controlled current value ('auto' or a type name). */
  value: string
  /** called with the new value: the engine's stored output after a pin, the held choice before one. */
  onChange: (next: string) => void
  /** true while a pin is in flight — the composer holds its send, so POST /api/output can never
   *  land after the POST /api/say it is meant to shape. */
  onPending?: (busy: boolean) => void
  /** D517, no project picked: the type the OWNER chose, which goes with the brief (null: none chosen,
   *  nothing is sent). Only the note reads it; the parent owns the value. */
  picked?: string | null
  /** D517: called with the owner's own choice when no project is picked, so the parent can send it. */
  onPick?: (next: string) => void
}): ReactElement {
  const [types, setTypes] = useState<OutputTypeRow[]>(() => (LIVE ? [] : MOCK_TYPES))
  const [note, setNote] = useState('')
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const aliveRef = useRef(true)
  /** bumped per scope read: an answer for a team the owner has left is dropped. */
  const runRef = useRef(0)
  /** a choice made with no project picked. Pinned against the team of the next pick. */
  const heldRef = useRef('')
  /** the parent's current value, read inside the effect without re-running it on every keystroke. */
  const valueRef = useRef(value)
  valueRef.current = value
  const pendingRef = useRef(onPending)
  pendingRef.current = onPending

  useEffect(
    () => () => {
      aliveRef.current = false
    },
    [],
  )

  function working(on: boolean): void {
    setBusy(on)
    pendingRef.current?.(on)
  }

  /** POST /api/output?dept {type}: store the choice for `team` and show what the engine stored. */
  async function store(team: string, next: string, shown: string, ok: () => boolean): Promise<void> {
    working(true)
    setNote('')
    onChange(next) // optimistic; replaced by the engine's own answer below
    try {
      const stored = await pinOutput(team, next)
      if (ok() && stored !== next) onChange(stored)
    } catch (err) {
      if (!ok()) return
      if (err instanceof ApiError && err.status === 409) {
        setLocked(true)
        setNote(STARTED)
        // the run exists: ask the engine what it is making rather than guessing (the 409 body is
        // J2's `{ok, output}`, not the envelope ApiError carries).
        const real = await fetchOutputSettings(team)
          .then((s) => s.output)
          .catch(() => shown)
        if (ok()) onChange(real || shown)
      } else {
        onChange(shown)
        setNote(err instanceof Error && err.message ? err.message : FAILED)
      }
    } finally {
      if (aliveRef.current) working(false)
    }
  }

  // Read the output types (and the stored current output) for the scope. A dept change re-reads —
  // and, when a choice was held with no project picked, stores it against the team just picked.
  useEffect(() => {
    if (!LIVE) {
      setTypes(MOCK_TYPES)
      return
    }
    const run = (runRef.current += 1)
    const ok = (): boolean => aliveRef.current && runRef.current === run
    setNote('')
    setLocked(false)
    void (async () => {
      let got
      try {
        got = await fetchOutputSettings(dept)
      } catch {
        return // the settings could not be read: keep what is shown, the list stays {auto}
      }
      if (!ok()) return
      setTypes(got.types)
      const held = heldRef.current
      if (held !== '' && dept.trim()) {
        heldRef.current = ''
        if (held === got.output) return // the team already makes this: nothing to store
        await store(dept.trim(), held, got.output, ok)
        return
      }
      // no unsaved choice: the engine's value for this scope is the truth the select shows
      if (held === '' && got.output && got.output !== valueRef.current) onChange(got.output)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept])

  const options = optionsFor(value, types)

  async function choose(next: string): Promise<void> {
    if (busy || locked || next === value) return
    if (!LIVE) {
      onChange(next)
      return
    }
    if (!dept.trim()) {
      // no team yet: hold it, and the dept effect above stores it as soon as a project is picked.
      heldRef.current = next
      onChange(next)
      onPick?.(next)
      return
    }
    heldRef.current = ''
    const run = runRef.current
    await store(dept.trim(), next, value, () => aliveRef.current && runRef.current === run)
  }

  const sent = picked !== null && picked !== AUTO_VALUE && picked !== '' ? picked : null
  const hint = note || (LIVE && !dept.trim() ? (sent !== null ? sentNote(labelOf(sent, types)) : NOT_SENT) : '')

  // The pick is ONE 36px control (label + select; the label never wraps). The hint is a sibling line of the
  // composer's toolbar (`.tb-note`: a full-width row of its own), never inside the control.
  return (
    <>
      <div className="outpick ctl">
        <label className="outpick-label lbl" htmlFor="outsel">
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
      </div>
      {hint && (
        <p className={`outpick-note tb-note${note === '' ? ' outpick-note-info' : ''}`} id="outpick-note" role="status">
          {hint}
        </p>
      )}
    </>
  )
}
