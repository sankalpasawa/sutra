import '../../styles/settings.css'
import { useEffect, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { settingsNav } from '../../components/shell/nav'
import type { SettingsPage } from '../../components/shell/nav'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { Page } from '../../components/ui/Page'
import { useEnter } from '../../motion/transitions'
import { useIndexCounts } from './useIndexCounts'
import type { IndexCounts } from './useIndexCounts'

/** Where every page of Settings, of the logs and of the run reports hangs. */
export const SETTINGS_CRUMB = { label: 'Settings and logs', to: '/settings?group=models' } as const

/** What stands at the end of an index line: a number, or a mark when something needs a look. */
function EndOf({ page, counts }: { page: SettingsPage; counts: IndexCounts }): ReactElement | null {
  const n = page.label === 'Recurring work' ? counts.recurring : page.label === 'Notes about you' ? counts.notes : null
  if (n) return <span className="n k-num">{n}</span>
  if (page.label === 'Health' && (counts.health === 'ask' || counts.health === 'bad')) return <Mark state={counts.health} size={14} label="something to look at" />
  return null
}

function Index({ on }: { on: string }): ReactElement {
  const counts = useIndexCounts()
  const here = useRef<HTMLAnchorElement>(null)
  // on a narrow window the index is one row that scrolls: the open page stands in the middle of what is seen of it, also after a panel took some of the room
  useEffect(() => {
    const show = (): void => void here.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
    show()
    const row = here.current?.closest('nav')
    if (!row || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(show)
    watch.observe(row)
    return () => watch.disconnect()
  }, [on])
  return (
    <nav className="st-index" aria-label="Settings and logs">
      {settingsNav.map((g) => (
        <div key={g.group} className="st-index-group">
          <span className="st-index-head">{g.group}</span>
          {g.pages.map((p) => (
            <Link key={p.to} ref={p.label === on ? here : undefined} to={p.to} className={`st-nav${p.label === on ? ' on' : ''}`} aria-current={p.label === on ? 'page' : undefined}>
              <Icon name={p.icon} size={15} />
              <span className="k-gr k-ell">{p.label}</span>
              <EndOf page={p} counts={counts} />
            </Link>
          ))}
        </div>
      ))}
    </nav>
  )
}

/** The one frame of Settings, the logs and the run reports: the index at the left, one sentence that says how things stand, then the page. */
export function SettingsFrame({
  on,
  title,
  crumbs,
  badge,
  tabs,
  actions,
  h1,
  sub,
  meta,
  tools,
  foot,
  right,
  size = 'text',
  children,
}: {
  /** The page of the index that is open, by its name in `settingsNav`. */
  on: string
  /** The name in the bar when it is not the index's own. */
  title?: ReactNode
  crumbs?: ReadonlyArray<{ label: string; to: string }>
  badge?: ReactNode
  tabs?: ReactNode
  actions?: ReactNode
  h1?: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  tools?: ReactNode
  /** The bar at the foot, for what is changed and not saved yet. */
  foot?: ReactNode
  right?: ReactNode
  /** How wide the page runs: words (860), a little more (900), or a table (1400). */
  size?: 'text' | 'wide' | 'table'
  children: ReactNode
}): ReactElement {
  return (
    <Page label={on} crumbs={crumbs ?? [SETTINGS_CRUMB]} title={title ?? on} badge={badge} tabs={tabs} actions={actions} right={right} flush fixed>
      <div className="st-split">
        <Index on={on} />
        <div className="st-main">
          <motion.div {...useEnter()} className="st-scroll">
            <div className={`st-body ${size}`}>
              {h1 !== undefined && (
                <div className="st-head">
                  <div className="k-gr">
                    <h1 tabIndex={-1}>{h1}</h1>
                    {sub && <p>{sub}</p>}
                  </div>
                  {meta}
                </div>
              )}
              {tools && <div className="st-tools">{tools}</div>}
              {children}
            </div>
          </motion.div>
          {foot}
        </div>
      </div>
    </Page>
  )
}
