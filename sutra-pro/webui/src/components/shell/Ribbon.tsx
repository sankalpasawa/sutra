import type { ReactElement } from 'react'
import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { primaryNav } from './nav'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'

/** The 56px Obsidian-style ribbon (deck screen 11), used by the Vault. */
export function Ribbon(): ReactElement {
  const counts = { attention: useNeedsYouCount() }
  return (
    <div className="ribbon" aria-label="Sutra Pro">
      <NavLink to="/" className="mark bric" title="Sutra Pro home" aria-label="Sutra Pro home">
        S
      </NavLink>
      {primaryNav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => `rico${isActive ? ' on' : ''}`}
          title={item.label}
          aria-label={item.label}
        >
          <Icon name={item.icon} size={20} />
          {item.badge && counts[item.badge] > 0 && <span className="bdg">{counts[item.badge]}</span>}
        </NavLink>
      ))}
      <div className="spring" />
      <NavLink to="/settings" className="rico" title="Settings &amp; logs" aria-label="Settings and logs">
        <Icon name="settings" />
      </NavLink>
    </div>
  )
}
