import type { ReactElement } from 'react'
import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { primaryNav } from './nav'
import { mockAttention } from '../../data/mock'

const counts = { attention: mockAttention }

/** The 56px Obsidian-style ribbon (deck screen 11), used by the Vault. */
export function Ribbon(): ReactElement {
  return (
    <div className="ribbon" aria-label="Sutra">
      <NavLink to="/" className="mark bric" title="Sutra home" aria-label="Sutra home">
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
