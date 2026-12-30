import { useEffect, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { Tag } from '../../components/ui/controls'
import { Mark } from '../../components/ui/Mark'
import { Failed, Waiting } from '../../components/ui/States'
import { Toast } from '../../components/ui/Toast'
import { readFailed } from '../../hooks/useSettings'
import type { Loaded, WriteNote } from '../../hooks/useSettings'

/** One thing to set: what it is, what it does, and the control at the right. */
export function Setting({ label, hint, error, tag, children }: { label: ReactNode; hint?: ReactNode; error?: string; tag?: ReactNode; children?: ReactNode }): ReactElement {
  return (
    <div className="st-row">
      <div className="k-gr">
        <div className="k-t14 k-b5 st-row-name">
          {label}
          {tag}
        </div>
        {hint && <div className="k-t13 k-m">{hint}</div>}
        {error && (
          <div className="k-t13 k-bad" role="alert">
            {error}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

export const Yours = ({ children = 'yours', title }: { children?: ReactNode; title?: string }): ReactElement => <Tag title={title}>{children}</Tag>

/** A box for a short value (a number, a time) with its unit. With `onCommit` it is kept when you press Enter or leave it, and Escape brings
 *  the old value back. While `disabled` it can be read and keeps its place, but takes nothing: a field that is switched off is left, and would be kept twice. */
export function ShortBox({
  label,
  value,
  onChange,
  onCommit,
  before,
  unit,
  width = 76,
  placeholder,
  invalid,
  disabled,
  middle,
  numeric = true,
}: {
  label: string
  value: string
  onChange?: (value: string) => void
  onCommit?: (value: string) => void
  before?: string
  unit?: string
  width?: number
  placeholder?: string
  invalid?: boolean
  disabled?: boolean
  /** The text stands in the middle (a time), not at the right (a number). */
  middle?: boolean
  numeric?: boolean
}): ReactElement {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = (): void => {
    if (onCommit && !disabled && text.trim() !== value.trim()) onCommit(text)
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') commit()
    else if (e.key === 'Escape' && onCommit && text !== value) {
      e.stopPropagation()
      setText(value)
    }
  }
  return (
    <span className="st-short">
      {before && <span className="k-t14 k-m">{before}</span>}
      <input
        className={`k-in${middle ? ' mid' : ''}`}
        type="text"
        inputMode={numeric ? 'decimal' : undefined}
        autoComplete="off"
        style={{ width }}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        readOnly={disabled}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          onChange?.(e.target.value)
        }}
        onKeyDown={keys}
        onBlur={commit}
      />
      {unit && <span className="k-t14 k-m">{unit}</span>}
    </span>
  )
}

/** A part of a page: its name, something at the right of the name, one quiet line, then what is in it. */
export const Part = ({ title, end, sub, children }: { title: string; end?: ReactNode; sub?: ReactNode; children: ReactNode }): ReactElement => (
  <section className="st-part" aria-label={title}>
    <div className="st-part-head">
      <h2 className="k-t16 k-gr">{title}</h2>
      {end}
    </div>
    {sub && <p className="k-t13 k-m">{sub}</p>}
    {children}
  </section>
)

/** What is changed and not kept yet. It stands at the foot of the page until you decide. */
export const SaveBar = ({ children, busy, error, onUndo, onSave }: { children: ReactNode; busy?: boolean; error?: string; onUndo: () => void; onSave: () => void }): ReactElement => (
  <div className="st-save" role="group" aria-label="Not saved yet">
    <Mark state={error ? 'bad' : 'ask'} size={15} />
    {error ? (
      <span className="k-t14 k-gr" role="alert">
        {error}
      </span>
    ) : (
      <span className="k-t14 k-gr k-ell">{children}</span>
    )}
    <Button look="ghost" disabled={busy} onClick={onUndo}>
      Undo
    </Button>
    <Button look="primary" disabled={busy} onClick={onSave}>
      Save
    </Button>
  </div>
)

/** How long the line that says "Saved" stays. */
export const SAID_MS = 4000

/** The line at the foot of the window after a change went through. A change that failed is told at the setting itself (`problemOf`). */
export function Said({ note }: { note: WriteNote | null }): ReactElement | null {
  const [gone, setGone] = useState<WriteNote | null>(null)
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setGone(note), SAID_MS)
    return () => clearTimeout(t)
  }, [note])
  return note && note !== gone && note.tone !== 'error' && note.text ? <Toast text={note.text} /> : null
}

/** The sentence of a change that failed, for the setting it belongs to. */
export const problemOf = (note: WriteNote | null, target?: string): string | undefined => (note?.tone === 'error' && note.target === target ? note.text : undefined)

/** One read of a page: the shape of what comes, the failure with a way to try again (every failed read of the page at once), or the thing itself. */
export function Ready<T>({ state, what, rows, children }: { state: Loaded<T>; what: string; rows?: number; children: (data: T) => ReactNode }): ReactElement {
  if (state.status === 'loading') return <Waiting rows={rows} label={`Reading ${what}`} />
  if (state.status === 'error') return <Failed left title={`${what[0].toUpperCase()}${what.slice(1)} could not be read.`} text="Check that Sutra Pro is still running, then try again." onRetry={readFailed} />
  return <>{children(state.data)}</>
}

/** A sentence for the head of the page while its read is on the way, or when it failed. */
export function headOf<T>(state: Loaded<T>, failed: string, say: (data: T) => { h1: ReactNode; sub?: ReactNode }): { h1: ReactNode; sub?: ReactNode } {
  if (state.status === 'ready') return say(state.data)
  return state.status === 'error' ? { h1: failed } : { h1: 'One moment.' }
}
