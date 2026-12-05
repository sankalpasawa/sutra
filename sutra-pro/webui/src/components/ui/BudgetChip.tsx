/** BudgetChip (D423) — the dollar budget one run may use (API price, estimated), as a reusable pill beside Go on the
 *  Home box and a team's start form. A pill reads "$20 budget ▾" and opens a popover titled "Run budget" with one row
 *  of choices: half, the default (tagged), double and Custom. Picked, Custom becomes the box in the same place and
 *  applies as you type; a bad amount marks it and changes nothing. A choice rides with the NEXT request only
 *  (`usd_budget`); nothing is sent for the default. The React port of the old budget_chip.js.
 *
 *  Mount it and read the chosen dollars from `onChange` (null = the default, so send nothing). The default comes from
 *  GET /api/engine/settings effective.usd_budget of the scope (fetchUsdBudget); pass it as `defaultUsd`, or leave it
 *  out and the chip reads it itself. */
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { LIVE } from '../../api/config'
import { budgetPresets, fetchUsdBudget, fmtUsd, parseBudget } from '../../api/engineSettings'

const NOTE = 'Asks before going over · estimated at API prices, not billed.'
const BAD = 'Dollars from $1 to $10,000'
const SOURCE_WORDS: Record<string, string> = { team: 'team default', default: 'default', request: 'this request' }
/** The default shown outside the served app when none is passed (matches mockEngineSettings' all-teams $30). */
const MOCK_DEFAULT = 30

export function BudgetChip({
  scope = '',
  source = 'default',
  defaultUsd,
  onChange,
}: {
  /** the team whose effective budget is the default ('' = every team). */
  scope?: string
  /** names the default for a screen reader ('team' or 'default'). */
  source?: 'team' | 'default'
  /** the default dollars; when omitted the chip reads GET /api/engine/settings itself. */
  defaultUsd?: number
  /** the chosen dollars for the next request, or null for the default (send nothing). */
  onChange?: (usd: number | null) => void
}): ReactElement | null {
  const [def, setDef] = useState<number | null>(defaultUsd ?? null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [typed, setTyped] = useState('')
  const popId = useId()
  const root = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (defaultUsd != null) {
      setDef(defaultUsd)
      return
    }
    if (!LIVE) {
      setDef(MOCK_DEFAULT)
      return
    }
    let alive = true
    void fetchUsdBudget(scope)
      .then((d) => alive && setDef(d))
      .catch(() => alive && setDef(20))
    return () => {
      alive = false
    }
  }, [defaultUsd, scope])

  // close on a click outside or Escape
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('click', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (def === null) return null // never drawn with a placeholder — only once the default is known

  const shown = chosen === null ? def : chosen
  const [half, mid, double] = budgetPresets(def)
  const badTyped = custom && typed.trim() !== '' && parseBudget(typed) === null
  const take = (n: number): void => {
    const picked = n === def ? null : n
    setChosen(picked)
    onChange?.(picked)
  }
  const pickPreset = (n: number): void => {
    setCustom(false)
    setTyped('')
    take(n)
    setOpen(false)
  }
  const srcWord = SOURCE_WORDS[chosen === null ? source : 'request'] ?? SOURCE_WORDS.default
  const on = (n: number): boolean => !custom && chosen !== null && Math.round(shown * 100) === Math.round(n * 100)

  const pick = (n: number, label: ReactElement | string): ReactElement => (
    <button type="button" className="bchippick" aria-pressed={on(n)} onClick={() => pickPreset(n)}>
      {label}
    </button>
  )

  return (
    <span className="bchip" ref={root}>
      <button
        type="button"
        className="bchippill ctl"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popId}
        aria-label={`${fmtUsd(shown)} budget, ${srcWord}, API price`}
        onClick={() => setOpen((o) => !o)}
      >
        {fmtUsd(shown)} budget <span className="bchipcaret" aria-hidden="true">▾</span>
      </button>
      <div className="bchippop" id={popId} role="dialog" aria-label="Run budget" hidden={!open}>
        <p className="bchiptitle">Run budget</p>
        <div className="bchiprow" role="group" aria-label="Budget for this request">
          {pick(half, fmtUsd(half))}
          {pick(
            mid,
            <>
              {fmtUsd(mid)} <small className="bchiptag">default</small>
            </>,
          )}
          {pick(double, fmtUsd(double))}
          {custom ? (
            <label className="bchipcustom">
              <span aria-hidden="true">$</span>
              <input
                className="bchipown"
                inputMode="decimal"
                autoComplete="off"
                placeholder="amount"
                value={typed}
                aria-label="Another amount, in dollars"
                aria-invalid={badTyped || undefined}
                aria-describedby={badTyped ? `${popId}err` : undefined}
                onChange={(e) => {
                  const v = e.target.value
                  setTyped(v)
                  const n = parseBudget(v)
                  if (n !== null) take(n)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (parseBudget(typed) !== null) setOpen(false)
                  }
                }}
              />
            </label>
          ) : (
            <button type="button" className="bchippick" aria-pressed={false} onClick={() => setCustom(true)}>
              Custom
            </button>
          )}
        </div>
        {custom && (
          <p className="bchiperr" id={`${popId}err`} hidden={!badTyped}>
            {BAD}
          </p>
        )}
        <p className="bchipnote">{NOTE}</p>
      </div>
    </span>
  )
}
