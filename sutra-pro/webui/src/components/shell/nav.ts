import type { IconName } from '../ui/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  /** When set, the item shows the live count badge for this key. */
  badge?: 'attention'
}

/** The primary destinations: the one list the sidebar draws, in its full form and in its 68px icon rail (the Vault page
 *  opens it as the rail). Nothing else draws a second copy of this list. */
export const primaryNav: NavItem[] = [
  { to: '/attention', label: 'Attention', icon: 'bell', badge: 'attention' },
  { to: '/agent-org', label: 'Agent Org', icon: 'org' },
  { to: '/work', label: 'Work', icon: 'folder' },
  { to: '/recipes', label: 'Recipes', icon: 'tune' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/vault', label: 'Vault', icon: 'vault' },
  { to: '/raw', label: 'Raw chat', icon: 'search' },
]
