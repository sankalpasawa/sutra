import '../styles/settings-groups.css'
import '../styles/settings-extras.css'
import '../styles/diagnostics.css'
import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSettings, useTeams } from '../hooks/useSettings'
import { GROUPS, groupDomId, type GroupId } from './settings/parts'
import { SetupGroup } from './settings/SetupGroup'
import { ConnectorsGroup } from './settings/ConnectorsGroup'
import { ModelsGroup } from './settings/ModelsGroup'
import { WorkdirGroup } from './settings/WorkdirGroup'
import { UsageGroup } from './settings/UsageGroup'
import { LimitsGroup, NoticesGroup } from './settings/LimitsGroups'
import { RecurringGroup } from './settings/RecurringGroup'
import { NotesGroup } from './settings/NotesGroup'
import { EngineGroup } from './settings/EngineGroup'
import { AppearanceGroup } from './settings/AppearanceGroup'
import { AboutGroup } from './settings/AboutGroup'
import { DIAGNOSTICS_PATH } from './settings/diagnostics/DiagnosticsScreen'

const isGroup = (v: string | null): v is GroupId => GROUPS.some((g) => g.id === v)
/** How long after a jump the scroll position does not move the index (the jump's own scroll would). */
const JUMP_HOLD_MS = 900

/** Settings &amp; logs — every setting of Sutra Pro on this machine, in groups: connectors, models, the working folder,
 *  usage, limits, notifications, recurring work, notes, the engine, appearance and the app itself. Each group reads its
 *  own /api/* route and writes through it (see api/settings.ts, api/engineSettings.ts); a read that fails says so, never
 *  sample data. The index on the left jumps to a group; /settings?group=<id> opens at one. */
export function SettingsScreen(): ReactElement {
  const { providers, usage, appInfo, failed } = useSettings()
  const teams = useTeams()
  const [params, setParams] = useSearchParams()
  const asked = params.get('group')
  const [active, setActive] = useState<GroupId>(isGroup(asked) ? asked : GROUPS[0].id)
  const scrollRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const jumped = useRef<{ id: string; at: number }>({ id: '', at: 0 })
  const frame = useRef(0)

  // A link to /settings?group=<id> (from anywhere in the app) opens at that group.
  useEffect(() => {
    if (!isGroup(asked)) return
    setActive(asked)
    if (jumped.current.id === asked) return // the index already scrolled there
    jumped.current = { id: asked, at: Date.now() }
    document.getElementById(groupDomId(asked))?.scrollIntoView?.({ block: 'start' })
  }, [asked])

  useEffect(
    () => () => {
      if (frame.current && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame.current)
    },
    [],
  )

  // In a narrow window the index is a row that scrolls sideways: keep the current group's button in view.
  useEffect(() => {
    const nav = navRef.current
    const btn = nav?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!nav || !btn || nav.scrollWidth <= nav.clientWidth) return
    const b = btn.getBoundingClientRect()
    const n = nav.getBoundingClientRect()
    if (b.left < n.left || b.right > n.right) nav.scrollLeft += b.left - n.left - 16
  }, [active])

  const jump = (id: GroupId): void => {
    setActive(id)
    jumped.current = { id, at: Date.now() }
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(groupDomId(id))?.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    setParams({ group: id }, { replace: true })
  }

  /** The index follows the scroll: the current group is the last one whose top has passed the top of the pane. */
  const onScroll = (): void => {
    if (frame.current || typeof requestAnimationFrame !== 'function') return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const box = scrollRef.current
      if (!box || Date.now() - jumped.current.at < JUMP_HOLD_MS) return
      const top = box.getBoundingClientRect().top + 40
      let current: GroupId = GROUPS[0].id
      for (const g of GROUPS) {
        const el = document.getElementById(groupDomId(g.id))
        if (el && el.getBoundingClientRect().top <= top) current = g.id
      }
      setActive(current)
    })
  }

  return (
    <div className="set">
      <div className="topbar set-top">
        <div>
          <h1 className="bric">Settings &amp; logs</h1>
          <div className="sub">
            Your connectors and models, what the agents have spent and may spend, their standing work, and how Sutra Pro is set up on this
            machine.
          </div>
        </div>
        <Link to="/logs" className="btn">
          Logs &amp; diagnostics
        </Link>
      </div>

      <div className="sg-body">
        <nav className="sg-index" aria-label="Settings groups" ref={navRef}>
          {GROUPS.map((g) => (
            <button key={g.id} type="button" aria-current={active === g.id ? 'true' : undefined} onClick={() => jump(g.id)}>
              {g.label}
            </button>
          ))}
          <Link className="sg-index-diag" to={DIAGNOSTICS_PATH}>
            System overview · Agent diagnostics <span aria-hidden="true">→</span>
          </Link>
        </nav>

        <div className="set-scroll sg-scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="sg-inner">
            <SetupGroup />

            <ConnectorsGroup />

            <ModelsGroup providers={providers} />

            <WorkdirGroup />

            <UsageGroup usage={usage} failed={failed.usage} />

            <LimitsGroup />

            <NoticesGroup />

            <RecurringGroup teams={teams.state} />

            <NotesGroup />

            <EngineGroup teams={teams.state} dataDir={appInfo?.dataDir ?? ''} />

            <AppearanceGroup />

            <AboutGroup appInfo={appInfo} failed={failed.appInfo} />
          </div>
        </div>
      </div>
    </div>
  )
}
