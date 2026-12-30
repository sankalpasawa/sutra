import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { KeyboardEvent, ReactElement } from 'react'
import { SECTION_NAME_CHARS } from '../../api/sections'
import { deleteErrorWords, hideTeam } from '../../api/teams'
import { Confirm } from '../ui/Dialog'
import { Kbd } from '../ui/controls'

/** The seconds that are left to take something back. */
export function Left({ ms }: { ms: number }): ReactElement {
  const [end] = useState(() => Date.now() + ms)
  const [left, setLeft] = useState(Math.ceil(ms / 1000))
  useEffect(() => {
    const tick = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250)
    return () => clearInterval(tick)
  }, [end])
  return (
    <span className="sb-left" aria-hidden="true">
      {left} s
    </span>
  )
}

/** The question before a project is deleted (DELETE /api/teams/<id> hides it: its runs and files stay on the disk). */
export function DeleteProject({ team, onClose, onGone }: { team: { id: string; name: string }; onClose: () => void; onGone: () => void }): ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Confirm
      title={`Delete ${team.name}?`}
      text="It leaves the sidebar, with its chat and its runs. Its files stay on this computer."
      yes="Delete"
      bad
      busy={busy}
      error={error}
      onClose={onClose}
      onYes={() => {
        setBusy(true)
        void hideTeam(team.id)
          .then(
            (hidden) => (hidden ? onGone() : setError('That project could not be deleted.')),
            (err: unknown) => setError(deleteErrorWords(err)),
          )
          .finally(() => setBusy(false))
      }}
    />
  )
}

/** The box a section or a project is named in. Enter keeps the name, Escape drops it (`byKey`: the keyboard is still here), and leaving the box keeps
 *  what was typed. */
export function NameBox({ initial, label, then, maxLength = SECTION_NAME_CHARS, onDone }: { initial: string; label: string; then?: string; maxLength?: number; onDone: (name: string | null, byKey: boolean) => void }): ReactElement {
  const [value, setValue] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const [at, setAt] = useState({ left: 0, top: 0 })
  // what the keys do stands beside the box, over the page: the list of projects does not move
  useLayoutEffect(() => {
    const r = input.current?.getBoundingClientRect()
    if (r) setAt({ left: r.right + 8, top: r.top - 6 })
  }, [])
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const finish = (name: string | null, byKey: boolean): void => {
    if (done.current) return
    done.current = true
    onDone(name, byKey)
  }
  return (
    <div className="sb-name">
      <input
        ref={input}
        className="k-in"
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        placeholder="Name"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          finish(e.key === 'Enter' ? value : null, true)
        }}
        onBlur={() => finish(value, false)}
      />
      {createPortal(
        <div className="k-mn sb-hint" style={at}>
          <Kbd>Enter</Kbd> keeps it, <Kbd>Esc</Kbd> does not.
          {then && <p className="k-t13 k-m">{then}</p>}
        </div>,
        document.body,
      )}
    </div>
  )
}
