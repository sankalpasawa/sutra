import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { FlowCheck } from '../../../api/runPanels'
import { Button } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import { Wf } from '../../../components/ui/lists'
import type { NestNode } from '../map/nest'

/** One part of a panel: its head, a count or a link at the right, and what it holds. */
export const Part = ({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }): ReactElement => (
  <section className="rs-part">
    <div className="rs-head">
      <h3>{title}</h3>
      {end}
    </div>
    {children}
  </section>
)

/** The two buttons at the foot of a panel. */
export const Foot = ({ children }: { children: ReactNode }): ReactElement => <footer className="rs-foot">{children}</footer>

/** One line of a history: when, what kind of thing, the words, and a quieter line under them. What goes on now shines. */
export const Did = ({ at, icon, now, note, children }: { at: string; icon: IconName; now?: boolean; note?: ReactNode; children: ReactNode }): ReactElement => (
  <li className="rs-did">
    <span className="k-num rs-at">{at}</span>
    <Icon name={icon} size={14} />
    <span className="k-gr">
      <span className={`k-wrap${now ? ' k-shine' : ''}`}>{children}</span>
      {note && <span className="k-t13 k-m k-wrap rs-note">{note}</span>}
    </span>
  </li>
)

/** One thing that a workflow has to meet. */
export const CheckRow = ({ check, as: Box = 'li' }: { check: FlowCheck; as?: 'li' | 'div' }): ReactElement => (
  <Box className="rs-check">
    <Mark state={check.met === null ? 'next' : check.met ? 'done' : 'bad'} size={15} label={check.met === null ? 'not run yet' : check.met ? 'passed' : 'failed'} />
    <span className="k-gr k-wrap">
      {check.text}
      {check.note && <span className="k-t13 k-m rs-note">{check.note}</span>}
    </span>
  </Box>
)

/** One line about a file or a workflow, pressed to go there. */
export function Line({ sign, words, end, title, onOpen }: { sign: ReactNode; words: ReactNode; end?: ReactNode; title?: string; onOpen?: () => void }): ReactElement {
  const inner = (
    <>
      {sign}
      <span className="k-gr k-ell">{words}</span>
      {end && <span className="k-t12 k-m k-ell rs-end">{end}</span>}
    </>
  )
  return (
    <li>
      {onOpen ? (
        <button type="button" className="rs-line" title={title} onClick={onOpen}>
          {inner}
        </button>
      ) : (
        <span className="rs-line" title={title}>
          {inner}
        </span>
      )}
    </li>
  )
}

export const FlowLine = ({ n, end, onOpen }: { n: NestNode; end?: ReactNode; onOpen: () => void }): ReactElement => (
  <Line sign={<Mark state={n.state} size={14} />} words={<Wf tag={n.tag} name={n.name} />} end={end} title={`${n.tag} ${n.name}`} onOpen={onOpen} />
)

/** The sign of a file: filled when it is finished, hollow while it is being made or only planned. */
export const Diamond = ({ made }: { made?: boolean }): ReactElement => <i className={`rs-dia${made ? ' made' : ''}`} aria-hidden="true" />

/** A list under its small name. Past `most` lines the rest waits behind "N more". */
export function Group({ name, most = 4, children }: { name?: string; most?: number; children: readonly ReactElement[] }): ReactElement | null {
  const [all, setAll] = useState(false)
  if (children.length === 0) return null
  const shown = all || children.length <= most ? children.length : most - 1
  return (
    <div className="rs-group">
      {name && <span className="k-t12 k-m">{name}</span>}
      <ul>
        {children.slice(0, shown)}
        {shown < children.length && <Line sign={<Icon name="more" size={14} />} words={`${children.length - shown} more`} onOpen={() => setAll(true)} />}
      </ul>
    </div>
  )
}

/** A part that could not be read, small enough for the middle of a panel. */
export const NotRead = ({ what, more, onRetry }: { what: string; more?: string; onRetry: () => void }): ReactElement => (
  <div className="k-row rs-unread" role="alert">
    <span className="k-gr k-t13 k-m">{what} could not be read.{more && ` ${more}`}</span>
    <Button small icon="refresh" onClick={onRetry}>
      Try again
    </Button>
  </div>
)

/** The place of a few lines while they are read. */
export const Coming = ({ label }: { label: string }): ReactElement => (
  <div role="status" aria-label={label} className="k-col rs-coming">
    <span className="k-sk" />
    <span className="k-sk" />
    <span className="k-sk" />
  </div>
)
