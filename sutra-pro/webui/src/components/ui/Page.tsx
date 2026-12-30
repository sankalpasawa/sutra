import type { ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { useEnter, useFade } from '../../motion/transitions'
import { Icon } from './Icon'
import { IconButton } from './Button'

export interface TopBarProps {
  /** The pages above this one, outermost first. */
  crumbs?: ReadonlyArray<{ label: string; to: string }>
  title: ReactNode
  /** The state of the page's thing, beside its name. */
  badge?: ReactNode
  tabs?: ReactNode
  actions?: ReactNode
}

/** The slim bar over a page: where you are, its state, its views, and what you can do with it. */
export const TopBar = ({ crumbs = [], title, badge, tabs, actions }: TopBarProps): ReactElement => (
  <header className="k-tb">
    {crumbs.map((c) => (
      <span key={c.to} className="k-row" style={{ gap: 12, flex: 'none' }}>
        <Link to={c.to} className="k-crumb">
          {c.label}
        </Link>
        <span className="k-step">
          <Icon name="right" size={14} />
        </span>
      </span>
    ))}
    <span className="k-ttl">{title}</span>
    {badge}
    <span className="k-gr" />
    {tabs}
    {tabs && actions && <span className="k-bar" />}
    {actions}
  </header>
)

/** A page of the app: its bar, the one sentence that says how things stand, its tools, its body, and one column at the right (`right`: a
 *  SidePanel or a chat). `flush` takes the room around the body away, `fixed` lets the body scroll inside its own parts. `shows` names the tab that is open. */
export function Page({
  label,
  h1,
  sub,
  meta,
  tools,
  banner,
  foot,
  right,
  flush,
  fixed,
  shows,
  children,
  ...bar
}: TopBarProps & {
  /** The page's name for a screen reader. */
  label: string
  h1?: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  tools?: ReactNode
  banner?: ReactNode
  foot?: ReactNode
  right?: ReactNode
  flush?: boolean
  fixed?: boolean
  shows?: string
  children: ReactNode
}): ReactElement {
  const fade = useFade(shows)
  return (
    <div className="k-screen">
      <section className="k-pg" aria-label={label}>
        <TopBar {...bar} />
        {banner}
        {h1 !== undefined && (
          <div className="k-hl">
            <div className="k-gr">
              <h1 tabIndex={-1}>{h1}</h1>
              {sub && <p>{sub}</p>}
            </div>
            {meta && <div className="k-meta">{meta}</div>}
          </div>
        )}
        {tools && <div className="k-tools">{tools}</div>}
        <motion.div animate={fade} className={`k-bd${flush ? ' flush' : ''}${fixed ? ' fix' : ''}`}>
          {children}
        </motion.div>
        {foot}
      </section>
      {right}
    </div>
  )
}

/** What stands at the right of a page: one panel at a time, as wide as the chat. It comes in from the right, and fades when it shows something else (`label`). */
export function SidePanel({ label, title, sign, actions, onClose, foot, children }: { label: string; title: ReactNode; sign?: ReactNode; actions?: ReactNode; onClose?: () => void; foot?: ReactNode; children: ReactNode }): ReactElement {
  const fade = useFade(label)
  return (
    <motion.aside {...useEnter('right')} className="k-side" aria-label={label}>
      <header>
        {sign}
        <span className="k-gr k-ell">{title}</span>
        {actions}
        {onClose && <IconButton icon="x" label="Close" onClick={onClose} />}
      </header>
      <motion.div animate={fade} className="k-in-s">
        {children}
      </motion.div>
      {foot}
    </motion.aside>
  )
}
