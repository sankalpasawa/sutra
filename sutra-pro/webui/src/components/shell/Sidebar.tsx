import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { BadgeAnchor } from '../ui/BadgeAnchor'
import { primaryNav } from './nav'
import { SidebarProjects } from './SidebarProjects'
import { ThemeToggle } from './ThemeToggle'
import { useProjects } from '../../hooks/useProjects'
import { useTeamList } from '../../hooks/useTeamList'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'
import { applyAvatarStyle, bootAvatarStyle } from '../../api/appearance'

/** How long the pointer rests on the rail's left edge before the sidebar peeks out, and how long after it leaves before it goes. */
export const PEEK_OPEN_MS = 220
export const PEEK_CLOSE_MS = 280
/** The strip along the rail's left edge, in px, that the pointer must rest on. */
export const PEEK_EDGE_PX = 14

/** The full 264px sidebar (deck screen 10): brand, New project, primary nav, then the
 *  projects (SidebarProjects: the Find a project box, the owner's sections, All projects, the multi-team plans, the Archived group),
 *  and the footer with the one theme toggle.
 *
 *  `compact` is the 68px icon rail, one grid for every icon and badge; the owner's own click on the collapse button wins
 *  over it until the page is left (the Vault asks for the rail, the other pages for the full sidebar).
 *
 *  The rail PEEKS (deck 02): the pointer resting on its left edge, or focus entering it, floats the full sidebar over the page.
 *  "Keep sidebar open" in that panel expands the sidebar for good; Escape, leaving it, or opening a page closes the peek. */
export function Sidebar({ compact = false }: { compact?: boolean }): ReactElement {
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null)
  const collapsed = userCollapsed ?? compact
  const [peeking, setPeeking] = useState(false)
  const teams = useTeamList()
  const { projects: plans, reload: reloadPlans } = useProjects()
  const counts = { attention: useNeedsYouCount() }
  const location = useLocation()
  const rail = useRef<HTMLElement>(null)
  const panel = useRef<HTMLElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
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

  // the team avatar style the owner chose reaches every page through the boot block; apply it once so the avatar CSS
  // (<html data-avatars>) is right from the first paint, as the old avatars.js does (Settings changes it live)
  useEffect(() => {
    applyAvatarStyle(bootAvatarStyle())
  }, [])

  // opening a page, or the sidebar coming back for good, ends the peek
  useEffect(() => {
    cancel()
    setPeeking(false)
  }, [location.pathname, collapsed, cancel])

  const stillInside = (to: EventTarget | null): boolean => to instanceof Node && (rail.current?.contains(to) === true || panel.current?.contains(to) === true)
  const closeOnEscape = (e: { key: string; stopPropagation: () => void }): void => {
    if (e.key !== 'Escape' || !peeking) return
    e.stopPropagation()
    cancel()
    // focus that was in the panel goes back to the rail's button, so the keyboard is not left on nothing
    if (panel.current?.contains(document.activeElement)) expandButton.current?.focus()
    setPeeking(false)
  }

  const keepOpen = (): void => {
    cancel()
    expandButton.current?.focus() // the panel is about to go: the keyboard lands on the sidebar's own button
    setPeeking(false)
    setUserCollapsed(false)
  }

  const body = (peek: boolean, brandButton: ReactNode): ReactElement => (
    <>
      <div className="brand">
        {(!collapsed || peek) && <span className="logo bric">Sutra Pro</span>}
        {brandButton}
      </div>

      <NavLink to="/new" className="newbtn">
        <Icon name="plus" size={16} />
        <span>New project</span>
      </NavLink>

      <div className="nav-scroll">
        {primaryNav.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => `navrow${isActive ? ' active' : ''}`}>
            {item.badge ? <BadgeAnchor icon={item.icon} count={counts[item.badge]} label="waiting" /> : <Icon name={item.icon} className="icon" />}
            <span className="label">{item.label}</span>
          </NavLink>
        ))}

        <SidebarProjects teams={teams.teams} teamsStatus={teams.status} reload={teams.reload} plans={plans} reloadPlans={reloadPlans} />
      </div>

      <div className="sidebar-foot">
        <NavLink to="/settings" className="footlink">
          <Icon name="settings" />
          <span className="label">Settings &amp; logs</span>
        </NavLink>
        <ThemeToggle />
      </div>
    </>
  )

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
          // the edge: the rail's icons stay the only children on one x-centre (layout audit R7).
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
          if (!collapsed || pressed.current) return
          cancel()
          setPeeking(true)
        }}
        onBlur={(e) => {
          if (peeking && !stillInside(e.relatedTarget)) later(PEEK_CLOSE_MS, false)
        }}
        onKeyDown={closeOnEscape}
      >
        {body(
          false,
          <button
            ref={expandButton}
            type="button"
            className="iconbtn"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setUserCollapsed(!collapsed)}
          >
            <Icon name="collapse" />
          </button>,
        )}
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
          {body(
            true,
            <button type="button" className="iconbtn sb-pin" aria-label="Keep sidebar open" title="Keep sidebar open" onClick={keepOpen}>
              <Icon name="collapse" />
            </button>,
          )}
        </nav>
      )}
    </>
  )
}
