import { useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { IconButton } from '../../../components/ui/Button'
import { Switch } from '../../../components/ui/controls'

/** One thing the team knows: its words, where it is from, and what can be done with it. The pen turns the words into a box: Enter keeps them, Escape gives
 *  the old ones back. */
export function KnownRow({
  text,
  sub,
  on,
  busy,
  edit,
  remove,
  max,
  open,
  onSwitch,
  onText,
  onRemove,
}: {
  text: string
  sub: string
  on: boolean
  busy: boolean
  /** The names of the pen and the bin. */
  edit: string
  remove: string
  max: number
  /** The words can be pressed to see more of it. */
  open?: { on: boolean; act: () => void }
  onSwitch: (on: boolean) => void
  /** True when the new words were kept. */
  onText: (text: string) => Promise<boolean>
  onRemove: () => void
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null)
  const keep = async (): Promise<void> => {
    const next = (draft ?? '').trim()
    if (next === '' || next === text || (await onText(next))) setDraft(null)
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') void keep()
    else setDraft(null)
  }
  if (draft !== null)
    return (
      <li>
        <input className="k-in" autoFocus aria-label={`${edit}: ${text}`} value={draft} maxLength={max} readOnly={busy} onChange={(e) => setDraft(e.target.value)} onKeyDown={keys} />
        <IconButton small icon="check" label="Keep it" disabled={busy} onClick={() => void keep()} />
        <IconButton small icon="x" label="Leave it as it was" onClick={() => setDraft(null)} />
      </li>
    )
  return (
    <li className={on ? undefined : 'off'}>
      <div className="k-gr">
        {open ? (
          <button type="button" className="k-lk k-ell" aria-pressed={open.on} title={text} onClick={open.act}>
            {text}
          </button>
        ) : (
          <span className="k-wrap">{text}</span>
        )}
        {sub && <span className="k-t12 k-m k-ell">{sub}</span>}
      </div>
      <IconButton small icon="pen" label={`${edit} ${text}`} disabled={busy} onClick={() => setDraft(text)} />
      <IconButton small icon="trash" label={`${remove} ${text}`} disabled={busy} onClick={onRemove} />
      <Switch quiet label={`Use ${text}`} checked={on} disabled={busy} onChange={onSwitch} />
    </li>
  )
}
