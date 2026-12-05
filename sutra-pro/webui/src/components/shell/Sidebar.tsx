import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { primaryNav } from './nav'
import { SidebarProjects } from './SidebarProjects'
import { useProjects } from '../../hooks/useProjects'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'
import { effectiveTheme, toggleTheme } from '../../lib/theme'
import { applyAvatarStyle, bootAvatarStyle } from '../../api/appearance'

/** The full 264px sidebar (deck screen 10): brand, New project, primary nav, then the
 *  projects (SidebarProjects: the Find a project box, the owner's sections, All projects,
 *  each project with its status dot), and the footer. */
export function Sidebar(): ReactElement {
  const [collapsed, setCollapsed] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(effectiveTheme())
  const { projects, reload } = useProjects()
  const counts = { attention: useNeedsYouCount() }

  // the team avatar style the owner chose reaches every page through the boot block; apply it once so the avatar CSS
  // (<html data-avatars>) is right from the first paint, as the old avatars.js does (Settings changes it live)
  useEffect(() => {
    applyAvatarStyle(bootAvatarStyle())
  }, [])

  return (
    <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Projects and sections">
      <div className="brand">
        {!collapsed && <span className="logo bric">Sutra Pro</span>}
        <button
          type="button"
          className="iconbtn"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed((c) => !c)}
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
            <Icon name={item.icon} className="icon" />
            <span className="label">{item.label}</span>
            {item.badge && counts[item.badge] > 0 && <span className="badge">{counts[item.badge]}</span>}
          </NavLink>
        ))}

        <SidebarProjects projects={projects} reload={reload} />
      </div>

      <div className="sidebar-foot">
        <NavLink to="/settings" className="footlink">
          <Icon name="settings" />
          <span className="label">Settings &amp; logs</span>
        </NavLink>
        <button
          type="button"
          className="iconbtn"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={() => setTheme(toggleTheme())}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </div>
    </nav>
  )
}
