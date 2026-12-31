import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { budgetPresets, fetchUsdBudget, parseBudget, writtenBudget } from '../../api/engineSettings'
import { moneyLimit } from '../../lib/money'
import { Button } from './Button'
import { Chip } from './Chip'
import { Popover } from './Popover'
import { Seg } from './controls'

/** What one request may use, in dollars at API prices (D423): the usual amounts, or one of your own. It goes with the NEXT request only;
 *  `onChange(null)` means the usual budget, so nothing is sent for it. The usual budget is the one the scope would run with
 *  (GET /api/engine/settings, `effective.usd_budget`). Until it is read the chip has its place and cannot be pressed, so that nothing beside it moves;
 *  when it cannot be read it says so, and offers the amounts around the engine's own default. When the request (`text`) states another budget in its
 *  words, a button beside the chip offers it: the words alone set no limit. */
export function BudgetChip({ scope = '', text = '', usd, onChange }: { scope?: string; text?: string; usd: number | null; onChange: (usd: number | null) => void }): ReactElement {
  const [usual, setUsual] = useState<number | null | undefined>(undefined)
  const [own, setOwn] = useState('')
  useEffect(() => {
    let alive = true
    fetchUsdBudget(scope).then(
      (d) => alive && setUsual(d),
      () => alive && setUsual(null),
    )
    return () => {
      alive = false
    }
  }, [scope])

  if (usual === undefined)
    return (
      <Chip icon="coin" disabled>
        Usual budget
      </Chip>
    )
  const now = usd ?? usual
  const written = writtenBudget(text)
  const amounts = budgetPresets(usual ?? 20)
  const wrong = own.trim() !== '' && parseBudget(own) === null
  const take = (n: number): void => onChange(n === usual ? null : n)

  return (
    <>
      <Popover label="Budget for this request" width={336} align="start" className="pad" trigger={(p) => <Chip icon="coin" {...p}>{now === null ? 'Usual budget' : `${moneyLimit(now)} budget`}</Chip>}>
        {(close) => (
          <>
            <span className="k-b6">Budget for this request</span>
            <Seg
              label="Budget"
              value={own.trim() ? '' : String(now)}
              options={amounts.map((n) => ({ value: String(n), label: moneyLimit(n) }))}
              onChange={(v) => {
                setOwn('')
                take(Number(v))
              }}
            />
            <label className="k-row bg-own">
              <span className="k-m">or your own</span>
              <input
                className="k-in"
                inputMode="decimal"
                autoComplete="off"
                placeholder="$1 to $10,000"
                aria-label="Your own amount in dollars"
                aria-invalid={wrong || undefined}
                value={own}
                onChange={(e) => {
                  setOwn(e.target.value)
                  const n = parseBudget(e.target.value)
                  if (n === null) onChange(null) // an emptied field, or one with a fault, is the usual budget
                  else take(n)
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  if (!wrong) close(true)
                }}
              />
            </label>
            {wrong && (
              <p className="k-t13 k-bad" role="alert">
                An amount from $1 to $10,000, please.
              </p>
            )}
            <p className="k-t13 k-m">
              <Link className="k-lk blue" to="/settings?group=engine">
                Your usual budget
              </Link>{' '}
              {usual === null ? 'could not be read just now.' : `is ${moneyLimit(usual)}.`}
              {usd !== null && ` You chose ${moneyLimit(usd)} for this one.`} The team asks before it goes over.
            </p>
            <p className="k-t13 k-m">Counted at API prices. Your plan covers it, so nothing is billed.</p>
          </>
        )}
      </Popover>
      {written !== null && written !== now && (
        <Button
          small
          onClick={(e) => {
            if (e.currentTarget.previousElementSibling instanceof HTMLElement) e.currentTarget.previousElementSibling.focus() // this button goes away
            setOwn('')
            take(written)
          }}
        >
          You wrote {moneyLimit(written)}. Use it as the limit?
        </Button>
      )}
    </>
  )
}
