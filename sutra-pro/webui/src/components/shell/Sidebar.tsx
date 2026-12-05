import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { BadgeAnchor } from '../ui/BadgeAnchor'
import { primaryNav } from './nav'
import { SidebarProjects } from './SidebarProjects'
import { ThemeToggle } from './ThemeToggle'
import { useProjects } from '../../hooks/useProjects'
import { useTeamList } from '../../hooks/useTeamList'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'
import { applyAvatarStyle, bootAvatarStyle } from '../../api/appearance'

/** The full 264px sidebar (deck screen 10): brand, New project, primary nav, then the
 *  projects (SidebarProjects: the Find a project box, the owner's sections, All projects, the multi-team plans),
 *  and the footer with the one theme toggle.
 *
 *  `compact` is the 68px icon rail, one grid for every icon and badge; the owner's own click on the collapse button wins
 *  over it until the page is left (the Vault asks for the rail, the other pages for the full sidebar). */
export function Sidebar({ compact = false }: { compact?: boolean }): ReactElement {
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null)
  const collapsed = userCollapsed ?? compact
  const teams = useTeamList()
  const { projects: plans } = useProjects()
  const counts = { attention: useNeedsYouCount() }

  // the team avatar style the owner chose reaches every page through the boot block; apply it once so the avatar CSS
  // (<html data-avatars>) is right from the first paint, as the old avatars.js does (Settings changes it live)
  useEffect(() => {
    applyAvatarStyle(bootAvatarStyle())
  }, [])

  return (
    <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Projects and sections" data-rail={collapsed ? '' : undefined}>
      <div className="brand">
        {!collapsed && <span className="logo bric">Sutra Pro</span>}
        <button
          type="button"
          className="iconbtn"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setUserCollapsed(!collapsed)}
        >
          <Icon name="collapse" />
        </button>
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

        <SidebarProjects teams={teams.teams} teamsStatus={teams.status} reload={teams.reload} plans={plans} />
      </div>

      <div className="sidebar-foot">
        <NavLink to="/settings" className="footlink">
          <Icon name="settings" />
          <span className="label">Settings &amp; logs</span>
        </NavLink>
        <ThemeToggle />
      </div>
    </nav>
  )
}
