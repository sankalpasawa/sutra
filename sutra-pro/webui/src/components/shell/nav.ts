import type { IconName } from '../ui/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  /** When set, the item shows the live count badge for this key. */
  badge?: 'needsYou'
}

/** The primary destinations, shared by the full sidebar and the Obsidian ribbon.
 *  NOTE (design question for the founder): the deck's 264px sidebar (screen 10)
 *  lists Needs you / Agent Org / Library, while the ribbon (screen 11) also shows
 *  Vault. We surface Vault in both for a coherent nav; confirm placement. */
export const primaryNav: NavItem[] = [
  { to: '/needs-you', label: 'Needs you', icon: 'bell', badge: 'needsYou' },
  { to: '/agent-org', label: 'Agent Org', icon: 'org' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/vault', label: 'Vault', icon: 'vault' },
]
