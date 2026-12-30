import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { whatHappened } from '../../api/client'
import { beforeAgain } from '../../lib/again'
import { Button } from './Button'
import { Mark } from './Mark'

const WIDE = [62, 48, 70, 55, 40, 66]

/** The one way to wait: the shape of the list that comes. */
export const Waiting = ({ rows = 5, label = 'Loading' }: { rows?: number; label?: string }): ReactElement => (
  <div role="status" aria-label={label} className="k-tbl">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="k-tr" style={{ gridTemplateColumns: '16px 1fr 100px' }}>
        <span className="k-sk" style={{ width: 16, height: 16, borderRadius: '50%' }} />
        <span className="k-sk" style={{ width: `${WIDE[i % 6]}%` }} />
        <span className="k-sk" />
      </div>
    ))}
  </div>
)

/** The one way to be empty: what will be here, and what to do about it (`children` are the buttons). */
export const Nothing = ({ title, text, sign, left, children }: { title: string; text?: ReactNode; sign?: ReactNode; left?: boolean; children?: ReactNode }): ReactElement => (
  <div className={`k-none${left ? ' left' : ''}`}>
    {sign}
    <h2>{title}</h2>
    {text && <p>{text}</p>}
    {children && <div className="acts">{children}</div>}
  </div>
)

/** The one way to fail: what could not be done, why (`error`, unless `text` says it better), a way to try it again, and what the program said, one press away.
 *  It is read out when it appears. */
export function Failed({ title, text, error, onRetry, left, children }: { title: string; text?: ReactNode; error?: unknown; onRetry?: () => void; left?: boolean; children?: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false)
  const why = error === undefined ? null : whatHappened(error)
  const words = text ?? why?.text
  return (
    <div role="alert">
      <Nothing title={title} text={onRetry && typeof words === 'string' ? beforeAgain(words) : words} left={left} sign={<Mark state="bad" size={24} />}>
        {onRetry && (
          <Button icon="refresh" onClick={onRetry}>
            Try again
          </Button>
        )}
        {children}
        {why && (
          <Button look="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
            What happened
          </Button>
        )}
        {why && open && <p className="k-t13 k-wrap">{why.detail}</p>}
      </Nothing>
    </div>
  )
}
