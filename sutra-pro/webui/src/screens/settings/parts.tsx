import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { systemHealthRoute } from '../../lib/routes'
import type { Loaded, WriteNote } from '../../hooks/useSettings'

/** The Settings groups, in the order the page shows them; the index on the left jumps to each. */
export const GROUPS = [
  { id: 'connectors', label: 'Connectors' },
  { id: 'models', label: 'Models' },
  { id: 'workdir', label: 'Working folder' },
  { id: 'usage', label: 'Usage & cost' },
  { id: 'limits', label: 'Limits' },
  { id: 'notices', label: 'Notifications' },
  { id: 'recurring', label: 'Recurring work' },
  { id: 'notes', label: 'Notes' },
  { id: 'engine', label: 'Engine' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'about', label: 'About' },
] as const
export type GroupId = (typeof GROUPS)[number]['id']

export const groupDomId = (id: GroupId): string => `set-${id}`

/** One group of Settings: a titled section the index can jump to. */
export function Group({ id, title, lede, children }: { id: GroupId; title: string; lede?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <section className="set-section" id={groupDomId(id)} data-group={id} aria-labelledby={`${groupDomId(id)}-h`}>
      <h2 className="set-h2" id={`${groupDomId(id)}-h`}>
        {title}
      </h2>
      {lede && <p className="sg-lede">{lede}</p>}
      {children}
    </section>
  )
}

/** The loading and failed states of a group's read. A failed read says so and offers to read again: never sample data. */
export function LoadState<T>({ state, what, onRetry }: { state: Loaded<T>; what: string; onRetry: () => void }): ReactElement | null {
  if (state.status === 'loading') {
    return (
      <div className="set-empty" role="status">
        Reading {what}…
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="set-empty sg-failed" role="alert">
        {what[0].toUpperCase() + what.slice(1)} could not be read right now.{' '}
        <button type="button" className="sg-link" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }
  return null
}

/** The outcome line of a write. It stays mounted (a polite live region) so the sentence is announced when it changes;
 *  with `target` it shows only the note of that control. */
export function WriteLine({ note, target }: { note: WriteNote | null; target?: string }): ReactElement {
  const mine = note && (note.target ?? '') === (target ?? '') ? note : null
  return (
    <span className={`sg-status ${mine ? mine.tone : ''}`} role="status" aria-live="polite">
      {mine?.text ?? ''}
    </span>
  )
}

/** A switch: a real checkbox (keyboard, focus ring and form semantics from the browser), drawn as a toggle. */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  ariaLabel,
}: {
  checked: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
  label: ReactNode
  ariaLabel?: string
}): ReactElement {
  return (
    <label className="sg-switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}

/** The top of Settings & logs, shared by the settings groups and System overview / Agent diagnostics. */
export function SettingsTop(): ReactElement {
  return (
    <div className="topbar set-top">
      <div>
        <h1 className="bric">Settings &amp; logs</h1>
        <div className="sub">
          Your connectors and models, what the agents have spent and may spend, their standing work, and how Sutra Pro is set up on this
          machine.
        </div>
      </div>
      <Link to="/logs" className="btn">
        Logs &amp; diagnostics
      </Link>
    </div>
  )
}

/** The foot of the Settings index: System overview and Agent diagnostics (D684), a screen of its own. */
export function HealthIndexLink({ current = false }: { current?: boolean }): ReactElement {
  return (
    <Link to={systemHealthRoute()} className="sg-index-health" aria-current={current ? 'true' : undefined}>
      System overview · Agent diagnostics <span aria-hidden="true">→</span>
    </Link>
  )
}
