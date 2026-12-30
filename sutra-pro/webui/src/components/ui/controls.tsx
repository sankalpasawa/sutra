import { useId } from 'react'
import type { InputHTMLAttributes, KeyboardEvent, ReactElement, ReactNode } from 'react'
import { IconButton } from './Button'
import { Icon } from './Icon'
import type { IconName } from './Icon'

export interface TabItem<K extends string> {
  key: K
  label: string
  icon?: IconName
  count?: number
  /** Nothing in it yet: it is shown and cannot be opened. The words say why, on hover. */
  off?: string
}

/** The views of one page. Arrow keys move between them, as the browser's own radio group does. */
export function Tabs<K extends string>({ label, items, on, onPick }: { label: string; items: ReadonlyArray<TabItem<K>>; on: K | null; onPick: (key: K) => void }): ReactElement {
  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const open = items.filter((x) => !x.off)
    const next = open[(open.findIndex((x) => x.key === on) + step + open.length) % open.length]
    if (!next) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus()
    onPick(next.key)
  }
  return (
    <div className="k-tabs" role="tablist" aria-label={label} onKeyDown={move}>
      {items.map((x) => (
        <button
          key={x.key}
          type="button"
          role="tab"
          className="k-tab"
          data-key={x.key}
          aria-selected={x.key === on}
          aria-disabled={x.off ? true : undefined}
          tabIndex={x.key === on ? 0 : -1}
          title={x.off}
          onClick={() => !x.off && onPick(x.key)}
        >
          {x.icon && <Icon name={x.icon} size={14} />}
          <span>{x.label}</span>
          {x.count !== undefined && <span className="k-num k-m k-t12">{x.count}</span>}
        </button>
      ))}
    </div>
  )
}

export interface Choice<K extends string> {
  value: K
  label: ReactNode
  sub?: ReactNode
  disabled?: boolean
}

/** One of a few, in one row. */
export function Seg<K extends string>({ label, options, value, onChange, small }: { label: string; options: ReadonlyArray<Choice<K>>; value: K; onChange: (value: K) => void; small?: boolean }): ReactElement {
  const name = useId()
  return (
    <span className={`k-sg${small ? ' sm' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </span>
  )
}

/** One of a few, each with a line that says what it means. `keys` shows the number that picks it (the caller listens to the key). */
export function Picks<K extends string>({ label, options, value, onChange, keys, cols, disabled }: { label: string; options: ReadonlyArray<Choice<K>>; value: K | null; onChange: (value: K) => void; keys?: boolean; cols?: boolean; disabled?: boolean }): ReactElement {
  const name = useId()
  return (
    <div className={`k-pks${cols ? ' cols' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <label key={o.value} className="k-pk">
          <input type="radio" name={name} value={o.value} checked={o.value === value} disabled={disabled || o.disabled} onChange={() => onChange(o.value)} />
          <span className="k-gr">
            <span className="k-b5 k-wrap">{o.label}</span>
            {o.sub && <span className="k-m k-t13" style={{ display: 'block' }}>{o.sub}</span>}
          </span>
          {keys && i < 9 && <Kbd>{i + 1}</Kbd>}
        </label>
      ))}
    </div>
  )
}

/** On or off. `label` is shown; with `quiet` it is only read out. */
export function Switch({ label, checked, onChange, disabled, small, quiet, title }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; small?: boolean; quiet?: boolean; title?: string }): ReactElement {
  return (
    <label className={`k-sw${small ? ' sm' : ''}`} title={title}>
      <input type="checkbox" role="switch" aria-label={quiet ? label : undefined} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {!quiet && <span>{label}</span>}
    </label>
  )
}

/** The browser's own select in the look of the app. */
export function Select<K extends string>({ label, options, value, onChange, disabled, small, width, title }: { label: string; options: ReadonlyArray<{ value: K; label: string; disabled?: boolean }>; value: K; onChange: (value: K) => void; disabled?: boolean; small?: boolean; width?: number; title?: string }): ReactElement {
  return (
    <span className={`k-sl${small ? ' sm' : ''}`} style={width ? { width } : undefined}>
      <select aria-label={label} title={title} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as K)}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="down" size={14} />
    </span>
  )
}

/** The box that finds something in the list below it. */
export function FindBox({ label, value, onChange, width, ...rest }: { label: string; value: string; onChange: (value: string) => void; width?: number } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'width'>): ReactElement {
  return (
    <span className="k-find" style={width ? { width } : undefined}>
      <Icon name="search" size={16} />
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {value !== '' && <IconButton icon="x" label="Clear the search" size={12} onClick={() => onChange('')} />}
    </span>
  )
}

/** A name over a control, and one line under it that says what it does. An `error` takes the place of the hint and is read out. */
export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode }): ReactElement {
  return (
    <div className="k-field">
      <span className="k-t14 k-b5">{label}</span>
      {children}
      {error ? (
        <span className="k-t12 k-bad" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="k-t12 k-m">{hint}</span>
      )}
    </div>
  )
}

/** How much of a whole: 21 of 50 built, $26 of $60 spent. */
export function Meter({ value, total, tone, width, label }: { value: number; total: number; tone?: 'ok' | 'warn' | 'bad'; width?: number; label?: string }): ReactElement {
  const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((100 * value) / total))) : 0
  return (
    <span className={`k-mt${tone ? ` ${tone}` : ''}`} role="img" aria-label={label ?? `${pct}%`} style={width ? { width, flex: 'none' } : undefined}>
      <i style={{ width: `${pct}%` }} />
    </span>
  )
}

export const Kbd = ({ children }: { children: ReactNode }): ReactElement => <kbd className="k-kbd">{children}</kbd>

export const Tag = ({ icon, title, children }: { icon?: IconName; title?: string; children: ReactNode }): ReactElement => (
  <span className="k-tg" title={title}>
    {icon && <Icon name={icon} size={12} />}
    {children}
  </span>
)
