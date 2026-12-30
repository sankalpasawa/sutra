import type { ReactElement } from 'react'
import type { EngineRow, FormValue } from '../../../api/engineSettings'
import { Button } from '../../../components/ui/Button'
import { Seg, Select, Switch } from '../../../components/ui/controls'
import { Setting, ShortBox, Yours } from '../../../components/ui/settings'
import type { FieldWords } from '../../../lib/engineGroups'

const BUILDERS = ['1', '2', '3', '4'].map((value) => ({ value, label: value }))
const FROM: Record<EngineRow['source'], string> = { team: 'yours, for this team', all: 'yours', default: '' }

/** One engine setting: its words, whether the value is yours, the way back, and the control its kind needs. `value` is in the page's own unit. */
export function EngineField({
  row,
  words,
  value,
  error,
  disabled,
  own,
  changed,
  put,
  onBack,
}: {
  row: EngineRow
  words: FieldWords
  value: FormValue
  error?: string
  disabled: boolean
  /** This layer holds a value of its own, so it can be put back. */
  own: boolean
  /** Changed here and not saved yet: it is yours already. */
  changed: boolean
  put: (value: FormValue) => void
  onBack: () => void
}): ReactElement {
  const control = (): ReactElement => {
    if (row.kind === 'toggle' || row.kind === 'flag') return <Switch quiet label={words.label} checked={value === true} disabled={disabled} onChange={put} />
    if (row.field === 'workspace') return <Switch quiet label={words.label} checked={value !== 'off'} disabled={disabled} onChange={(on) => put(on ? 'auto' : 'off')} />
    if (row.field === 'parallel_builders') return <Seg small label={words.label} options={BUILDERS.map((o) => ({ ...o, disabled }))} value={String(value)} onChange={put} />
    if (row.kind === 'choice') return <Select small width={176} label={words.label} options={row.choices} value={String(value)} disabled={disabled} onChange={put} />
    return <ShortBox label={words.label} value={String(value)} before={words.before} unit={words.unit} width={words.width ?? 176} placeholder={words.empty} invalid={error !== undefined} disabled={disabled} numeric={row.kind !== 'text'} middle={row.kind === 'text'} onChange={put} />
  }
  return (
    <Setting
      label={words.label}
      hint={row.implied ? `${words.hint ?? ''} It is on because the templates for whole results are on.`.trim() : words.hint}
      error={error}
      tag={(changed || row.source !== 'default') && <Yours>{changed ? 'yours' : FROM[row.source]}</Yours>}
    >
      <span className="st-end">
        {own && (
          <Button small look="ghost" disabled={disabled} aria-label={`Put back: ${words.label}`} onClick={onBack}>
            Put back
          </Button>
        )}
        {control()}
      </span>
    </Setting>
  )
}
