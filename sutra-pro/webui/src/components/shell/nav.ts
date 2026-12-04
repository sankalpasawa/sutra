import type { IconName } from '../ui/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  /** When set, the item shows the live count badge for this key. */
  badge?: 'attention'
}

/** The primary destinations, shared by the full sidebar and the compact ribbon.
 *  NOTE (design question for the founder): the deck's project/home sidebars
 *  (screens 00/03) list Attention + Agent Org; the Library page (10) also shows
 *  Library and the Vault ribbon (11) shows Vault. We surface Library + Vault in
 *  the nav too for a coherent, navigable app; confirm placement. */
export const primaryNav: NavItem[] = [
  { to: '/attention', label: 'Attention', icon: 'bell', badge: 'attention' },
  { to: '/agent-org', label: 'Agent Org', icon: 'org' },
  { to: '/work', label: 'Work', icon: 'folder' },
  { to: '/recipes', label: 'Recipes', icon: 'tune' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/vault', label: 'Vault', icon: 'vault' },
  { to: '/raw', label: 'Raw chat', icon: 'search' },
]
