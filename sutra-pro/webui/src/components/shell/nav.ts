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
  /** The lines of the page, as they stand there: each is found by its own words. (Those of Engine are in screens/settings/engine/engineGroups.) */
  lines?: ReadonlyArray<string>
}

/** The pages of Settings and of the logs: the index at the left of both, and the Find window. */
export const settingsNav: ReadonlyArray<{ group: string; pages: ReadonlyArray<SettingsPage> }> = [
  {
    group: 'Settings',
    pages: [
      { to: '/settings?group=models', label: 'Models', icon: 'chip', words: 'claude codex connector sign in set up install effort', lines: ['Who does the work', 'How long it thinks before it answers'] },
      { to: '/settings?group=usage', label: 'Usage and limits', icon: 'gauge', words: 'cost money dollars budget tokens', lines: ['Stop new work at', 'Keep some of the plan for you', 'Count test calls too', 'Each day', 'Where it went', 'The steps that cost most', 'The newest calls'] },
      { to: '/settings?group=workdir', label: 'Working folder', icon: 'folder', words: 'directory path files', lines: ['What the teams may do', 'The folders of your projects'] },
      { to: '/settings?group=notices', label: 'Notices', icon: 'bell', words: 'notifications desktop alert quiet hours', lines: ['Something needs you', 'Something is finished', 'Quiet from'] },
      { to: '/settings?group=recurring', label: 'Recurring work', icon: 'repeat', words: 'schedule every day month' },
      { to: '/settings?group=notes', label: 'Notes about you', icon: 'user', words: 'memory rules', lines: ['About you', 'How you like it done', 'Your work'] },
      { to: '/settings?group=engine', label: 'Engine', icon: 'sliders', words: 'how the teams work builders checks limits sandbox closed room safety' },
      { to: '/settings?group=look', label: 'Look', icon: 'palette', words: 'theme dark light appearance', lines: ['Narrow the sidebar while I watch a run', 'Movement', 'Size of the text'] },
      { to: '/settings?group=about', label: 'About', icon: 'info', words: 'version update backup', lines: ['Look for new versions by itself', 'Keep a safe copy'] },
    ],
  },
  {
    group: 'Logs',
    pages: [
      { to: '/logs?tab=health', label: 'Health', icon: 'pulse', words: 'logs doctor checks diagnostics' },
      { to: '/logs', label: 'Work log', icon: 'list', words: 'logs atoms steps history' },
      { to: '/settings/diagnostics', label: 'Run reports', icon: 'chart', words: 'logs diagnostics time tokens compare' },
    ],
  },
]
