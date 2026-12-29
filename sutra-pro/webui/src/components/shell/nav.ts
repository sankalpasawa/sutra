import type { IconName } from '../ui/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
}

/** The pages of the company: the one list the sidebar, its strip of icons and the Find window draw. */
export const primaryNav: NavItem[] = [
  { to: '/agent-org', label: 'Agent Org', icon: 'users' },
  { to: '/work', label: 'Work', icon: 'work' },
  { to: '/recipes', label: 'Recipes', icon: 'recipe' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/vault', label: 'Vault', icon: 'vault' },
  { to: '/raw', label: 'Raw chat', icon: 'code' },
]

export interface SettingsPage extends NavItem {
  /** Other words a person may look for it by. */
  words: string
}

/** The pages of Settings and of the logs: the index at the left of both, and the Find window. */
export const settingsNav: ReadonlyArray<{ group: string; pages: ReadonlyArray<SettingsPage> }> = [
  {
    group: 'Settings',
    pages: [
      { to: '/settings?group=models', label: 'Models', icon: 'chip', words: 'claude codex connector sign in set up install effort' },
      { to: '/settings?group=usage', label: 'Usage and limits', icon: 'gauge', words: 'cost money dollars budget tokens' },
      { to: '/settings?group=workdir', label: 'Working folder', icon: 'folder', words: 'directory path files' },
      { to: '/settings?group=notices', label: 'Notices', icon: 'bell', words: 'notifications desktop alert' },
      { to: '/settings?group=recurring', label: 'Recurring work', icon: 'repeat', words: 'schedule every day month' },
      { to: '/settings?group=notes', label: 'Notes about you', icon: 'user', words: 'memory rules' },
      { to: '/settings?group=engine', label: 'Engine', icon: 'sliders', words: 'how the teams work builders checks limits' },
      { to: '/settings?group=look', label: 'Look', icon: 'palette', words: 'theme dark light appearance' },
      { to: '/settings?group=about', label: 'About', icon: 'info', words: 'version update' },
    ],
  },
  {
    group: 'Logs',
    pages: [
      { to: '/logs?tab=health', label: 'Health', icon: 'pulse', words: 'doctor checks diagnostics' },
      { to: '/logs', label: 'Work log', icon: 'check', words: 'atoms steps history' },
      { to: '/settings/diagnostics', label: 'Run reports', icon: 'chart', words: 'diagnostics time tokens compare' },
    ],
  },
]
