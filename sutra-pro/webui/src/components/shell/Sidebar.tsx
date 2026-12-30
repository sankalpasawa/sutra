import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { IconButton } from '../ui/Button'
import { Kbd } from '../ui/controls'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'
import { Mark } from '../ui/Mark'
import { FindDialog } from './FindDialog'
import { primaryNav } from './nav'
import { SidebarProjects } from './SidebarProjects'
import { rowOfTeam, shownPlans } from './projectRows'
import type { ProjectRow } from './projectRows'
import { ThemeToggle } from './ThemeToggle'
import { useProjects } from '../../hooks/useProjects'
import { useTeamList } from '../../hooks/useTeamList'
import { useNeedsYouCount } from '../../hooks/useAttention'
import { useSectionsStore } from '../../hooks/useSections'
import { isArchivedTeam } from '../../api/sections'
import { keepFolded, readFolded } from '../../lib/folded'
import { RECENT_KEY, pushRecent, readIds, writeIds } from '../../lib/recent'
import { setNarrow, useNarrow } from '../../lib/theme'
import { useMedia } from '../../lib/useMedia'
import '../../styles/sidebar.css'

/** How long the pointer rests on the strip's left edge before the sidebar peeks out, and how long after it leaves before it goes. */
export const PEEK_OPEN_MS = 220
export const PEEK_CLOSE_MS = 280
/** The part of the strip, in px from its left edge, that the pointer must rest on. */
export const PEEK_EDGE_PX = 14
/** The most projects in the strip; what its other icons need, and what one project needs, in px. */
const RAIL_PROJECTS = 7
const RAIL_REST = 473
const RAIL_STEP = 36

const cls = (base: string) => ({ isActive }: { isActive: boolean }): string => `${base}${isActive ? ' active' : ''}`

/** The sidebar: New, Find, Attention, the pages of the company, then the owner's projects by section, and at the foot the settings.
 *
 *  `compact` is a strip of icons, for the pages where work is watched and the width belongs to the page (a project): a setting
 *  (Settings, Look), which the panel button changes too. On the other pages that button's choice is kept on its own (lib/folded).
 *
 *  The strip PEEKS (deck 02): the pointer resting on its left edge, or focus entering it, floats the full sidebar over the page. "Keep
 *  sidebar open" in that panel opens it for good; Escape, leaving it, or opening a page closes the peek. */
export function Sidebar({ compact = false }: { compact?: boolean }): ReactElement {
  const narrow = useNarrow()
  const [picked, setPicked] = useState(readFolded)
  const small = useMedia('(max-width: 900px)')
  const collapsed = compact ? narrow : (picked ?? small)
  const fold = (folded: boolean): void => {
    if (compact) return setNarrow(folded)
    keepFolded(folded)
    setPicked(folded)
  }
  const [peeking, setPeeking] = useState(false)
  const [finding, setFinding] = useState(false)
  const teams = useTeamList()
  const { projects } = useProjects()
  const plans = useMemo(() => shownPlans(projects), [projects])
  const { doc } = useSectionsStore()
  const waiting = useNeedsYouCount()
  const location = useLocation()
  const rail = useRef<HTMLElement>(null)
  const panel = useRef<HTMLElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // in a low window the strip has fewer projects, so that everything else stays in reach
  const [room, setRoom] = useState(RAIL_PROJECTS)
  useLayoutEffect(() => {
    const fit = (): void => {
      const high = rail.current?.clientHeight
      setRoom(high ? Math.min(RAIL_PROJECTS, Math.max(0, Math.floor((high - RAIL_REST) / RAIL_STEP))) : RAIL_PROJECTS)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [collapsed])
  // a mouse press focuses what it lands on; that is a click, not the keyboard arriving, so it does not bring the peek out
  const pressed = useRef(false)

  const cancel = useCallback((): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])
  const later = useCallback(
    (ms: number, next: boolean): void => {
      cancel()
      timer.current = setTimeout(() => {
        timer.current = null
        setPeeking(next)
      }, ms)
    },
    [cancel],
  )
  useEffect(() => cancel, [cancel])

  // opening a page, or the sidebar coming back for good, ends the peek
  useEffect(() => {
    cancel()
    setPeeking(false)
  }, [location.pathname, collapsed, cancel])

  // the projects opened lately, for the Find window and the Start page
  const opened = /^\/(?:team|project)\/([^/]+)/.exec(location.pathname)?.[1]
  useEffect(() => {
    if (opened) writeIds(RECENT_KEY, pushRecent(readIds(RECENT_KEY), decodeURIComponent(opened)))
  }, [opened])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      setFinding((on) => !on)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const stillInside = (to: EventTarget | null): boolean => to instanceof Node && (rail.current?.contains(to) === true || panel.current?.contains(to) === true)
  const closeOnEscape = (e: { key: string; stopPropagation: () => void }): void => {
    if (e.key !== 'Escape' || !peeking) return
    e.stopPropagation()
    cancel()
    // focus that was in the panel goes back to the strip's button, so the keyboard is not left on nothing
    if (panel.current?.contains(document.activeElement)) expandButton.current?.focus()
    setPeeking(false)
  }

  const find = (): void => {
    cancel()
    setPeeking(false)
    setFinding(true)
  }
  const count = waiting > 0 && (
    <span className="k-ct ask" aria-label={`${waiting} waiting`}>
      {waiting}
    </span>
  )

  const full = (brandButton: ReactNode): ReactElement => (
    <>
      <div className="brand">
        <span className="logo">Sutra Pro</span>
        {brandButton}
      </div>
      <NavLink to="/" end className={({ isActive }) => `navrow newbtn${isActive || location.pathname === '/new' ? ' active' : ''}`}>
        <Icon name="plus" size={16} />
        <span className="label">New</span>
      </NavLink>
      <button type="button" className="navrow" onClick={find}>
        <Icon name="search" size={16} />
        <span className="label">Find</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <NavLink to="/attention" className={cls('navrow')}>
        <Icon name="bell" size={16} />
        <span className="label">Attention</span>
        {count}
      </NavLink>
      <hr />
      <div className="sb-scroll">
        {primaryNav.map((item) => (
          <NavLink key={item.to} to={item.to} className={cls('navrow')}>
            <Icon name={item.icon} size={16} />
            <span className="label">{item.label}</span>
          </NavLink>
        ))}
        <SidebarProjects teams={teams.teams} plans={plans} teamsStatus={teams.status} reload={teams.reload} />
      </div>
      <div className="sidebar-foot">
        <NavLink to="/settings" className={cls(location.pathname === '/logs' ? 'navrow active' : 'navrow')}>
          <Icon name="sliders" size={16} />
          <span className="label">Settings and logs</span>
        </NavLink>
        <ThemeToggle />
      </div>
    </>
  )

  const iconLink = (to: string, label: string, icon: IconName, more: ReactNode = null): ReactElement => (
    <NavLink key={to} to={to} end={to === '/'} className={cls('iconbtn')} aria-label={label} title={label}>
      <Icon name={icon} size={16} />
      {more}
    </NavLink>
  )
  const strip = (): ReactElement => {
    // the project that is open, those that need you or are at work, then the newest
    const rank = (r: ProjectRow): number => (location.pathname === r.to ? 0 : r.state === 'ask' ? 1 : r.state === 'live' ? 2 : 3)
    const shown = [...teams.teams.filter((t) => !isArchivedTeam(doc, t.id)).map(rowOfTeam), ...plans]
      .map((t, i) => ({ t, i }))
      .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
      .slice(0, room)
      .sort((a, b) => a.i - b.i)
    return (
      <>
        <IconButton ref={expandButton} icon="panel" label="Expand sidebar" aria-pressed onClick={() => fold(false)} />
        {iconLink('/', 'New', 'plus')}
        <IconButton icon="search" label="Find" onClick={find} />
        {iconLink('/attention', 'Attention', 'bell', count)}
        <hr />
        {shown.map(({ t }) => (
          <NavLink key={t.id} to={t.to} className={cls('iconbtn')} aria-label={`${t.name}: ${t.word}`} title={`${t.name}: ${t.word}`}>
            <Mark state={t.state} size={14} />
          </NavLink>
        ))}
        <span className="k-gr" />
        {primaryNav.map((item) => iconLink(item.to, item.label, item.icon))}
        {iconLink(location.pathname === '/logs' ? '/logs' : '/settings', 'Settings and logs', 'sliders')}
      </>
    )
  }

  return (
    <>
      <nav
        ref={rail}
        className={`sidebar${collapsed ? ' collapsed' : ''}`}
        aria-label="Projects and sections"
        data-rail={collapsed ? '' : undefined}
        onMouseEnter={() => collapsed && peeking && cancel()}
        onMouseMove={(e) => {
          // resting on the left edge brings the sidebar out; moving off it (or on) takes the wait back. No element is drawn for
          // the edge: the strip's icons stay the only children on one x-centre (layout audit R7).
          if (!collapsed || peeking) return
          if (e.clientX - e.currentTarget.getBoundingClientRect().left <= PEEK_EDGE_PX) {
            if (!timer.current) later(PEEK_OPEN_MS, true)
          } else cancel()
        }}
        onMouseLeave={() => {
          if (!collapsed) return
          if (peeking) later(PEEK_CLOSE_MS, false)
          else cancel()
        }}
        onMouseDown={() => {
          pressed.current = true
          setTimeout(() => {
            pressed.current = false
          }, 0)
        }}
        onFocus={() => {
          if (!collapsed || pressed.current || finding) return
          cancel()
          setPeeking(true)
        }}
        onBlur={(e) => {
          if (peeking && !stillInside(e.relatedTarget)) later(PEEK_CLOSE_MS, false)
        }}
        onKeyDown={closeOnEscape}
      >
        {collapsed ? strip() : full(<IconButton icon="panel" label="Collapse sidebar" aria-pressed={false} onClick={() => fold(true)} />)}
      </nav>
      {collapsed && peeking && (
        <nav
          ref={panel}
          className="sidebar sidebar-peek"
          aria-label="Projects and sections (peeking)"
          onMouseEnter={cancel}
          onMouseLeave={() => later(PEEK_CLOSE_MS, false)}
          onBlur={(e) => {
            if (!stillInside(e.relatedTarget)) later(PEEK_CLOSE_MS, false)
          }}
          onFocus={cancel}
          onKeyDown={closeOnEscape}
        >
          {full(
            <IconButton
              icon="panel"
              label="Keep sidebar open"
              onClick={() => {
                cancel()
                setPeeking(false)
                fold(false)
              }}
            />,
          )}
        </nav>
      )}
      {finding && <FindDialog teams={teams.teams} plans={plans} waiting={waiting} onClose={() => setFinding(false)} />}
    </>
  )
}
