import { useState } from 'react'
import type { ReactElement } from 'react'
import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { StatusDot } from './StatusDot'
import { primaryNav } from './nav'
import { mockAttention, mockSections } from '../../data/mock'
import { useProjects } from '../../hooks/useProjects'
import { effectiveTheme, toggleTheme } from '../../lib/theme'

const counts = { attention: mockAttention }

/** The full 264px sidebar (deck screen 10): brand, New project, primary nav,
 *  sections + all projects with status dots, and the footer. */
export function Sidebar(): ReactElement {
  const [collapsed, setCollapsed] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(effectiveTheme())
  const { projects } = useProjects()

  return (
    <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Projects and sections">
      <div className="brand">
        {!collapsed && <span className="logo bric">Sutra</span>}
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

        <div className="sechead">
          <span className="label">My sections</span>
          <button type="button" className="iconbtn" aria-label="New section" title="New section">
            <Icon name="plus" size={14} />
          </button>
        </div>

        <div className="all-projects">All projects</div>
        <div className="sidebar-projects">
          {projects.map((p) => (
            <NavLink
              key={p.id}
              to={`/project/${p.id}`}
              className={({ isActive }) => `projrow${isActive ? ' sel' : ''}`}
            >
              <StatusDot status={p.status} />
              <span className="label">{p.name}</span>
            </NavLink>
          ))}
        </div>

        {mockSections.map((s) => (
          <div key={s.id}>
            <div className="sechead">
              <span className="label">{s.name}</span>
            </div>
          </div>
        ))}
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
