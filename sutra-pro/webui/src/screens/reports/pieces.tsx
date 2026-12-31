import { useEffect, useRef } from 'react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { Face } from '../../components/ui/Face'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import type { Who } from './words'

/** One thing the report says: how it stands, what it is, and a quiet line under it. With `onOpen` its name opens the rest of it. */
export const Item = ({ mark, title, children, onOpen, to, go, proof }: { mark: State; title: ReactNode; children?: ReactNode; onOpen?: () => void; to?: string; go?: string; proof?: { say: string; onPick: () => void } }): ReactElement => (
  <li className="rr-item">
    <span className="rr-sign">
      <Mark state={mark} size={15} />
    </span>
    <div className="k-gr">
      <div className="k-b5 k-wrap">
        {onOpen ? (
          <button type="button" className="k-lk" onClick={onOpen}>
            {title}
          </button>
        ) : (
          title
        )}
      </div>
      {(children || to) && (
        <div className="k-t13 k-m k-wrap">
          {children}{' '}
          {to && (
            <Link className="k-lk blue" to={to}>
              {go}
            </Link>
          )}
          {proof && (
            <button type="button" className="k-lk blue rr-proof" onClick={proof.onPick}>
              {proof.say}
            </button>
          )}
        </div>
      )}
    </div>
  </li>
)

/** A part of the page that is closed, and stands open and in sight when a tip leads to it. */
export function Fold({ on = false, ...rest }: { on?: boolean } & Pick<ComponentProps<typeof Disclosure>, 'title' | 'meta' | 'children'>): ReactElement {
  const here = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (on) here.current?.scrollIntoView?.({ block: 'start' })
  }, [on])
  return (
    <div ref={here}>
      <Disclosure className="rr-fold" reveal={on} {...rest} />
    </div>
  )
}

/** A part of a whole in percent; "<1%" for what is there and would be rounded away. */
export const percent = (part: number | null, whole: number | null): string => {
  if (part === null || !whole) return ''
  const n = Math.round((100 * part) / whole)
  return n === 0 && part > 0 ? '<1%' : `${n}%`
}

export interface BarRow {
  key: string
  name: ReactNode
  value: number
  text: string
  /** What stands behind the number, on hover. */
  title?: string
}
/** Bars with their numbers at the end, all from one zero. */
export function Bars({ label, rows, wide }: { label: string; rows: readonly BarRow[]; wide?: boolean }): ReactElement {
  const most = Math.max(...rows.map((r) => r.value), 0)
  return (
    <ul className={`rr-bars${wide ? ' wide' : ''}`} aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} title={r.title}>
          <span className="k-ell">{r.name}</span>
          <span className="rr-track" aria-hidden="true">
            <i style={{ width: `${most > 0 ? Math.max(0.4, (100 * r.value) / most) : 0.4}%` }} />
          </span>
          <span className="k-num k-t13 k-m r">{r.text}</span>
        </li>
      ))}
    </ul>
  )
}

/** Someone of the run: the face and the name. */
export const Person = ({ who, size = 26 }: { who: Who; size?: number }): ReactElement => (
  <span className="rr-person">
    {who.face ? <Face kind={who.face} no={who.no} size={size} /> : <span className="rr-noface" aria-hidden="true" style={{ width: size, height: size }}><Icon name={who.name === 'You' ? 'user' : 'box'} size={Math.round(size / 2)} /></span>}
    <span className="k-ell">{who.name}</span>
  </span>
)

/** A part of a panel at the right. */
export const PanelPart = ({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }): ReactElement => (
  <section className="rr-panel-part" aria-label={title}>
    <h3 className="k-t13">
      {title} {end && <span className="k-m k-num">{end}</span>}
    </h3>
    {children}
  </section>
)

/** Escape closes the panel at the right, and the focus goes back to what opened it. */
export function usePanelKeys(open: boolean, onClose: () => void): () => void {
  const from = useRef<HTMLElement | null>(null)
  const closing = useRef(onClose)
  closing.current = onClose
  const close = (): void => {
    closing.current()
    from.current?.focus()
  }
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    from.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const keys = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return
      if (e.target instanceof HTMLInputElement && e.target.value !== '') return
      latest.current()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [open])
  return close
}
