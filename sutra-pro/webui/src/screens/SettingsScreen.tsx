import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AboutPage } from './settings/AboutPage'
import { EnginePage } from './settings/engine/EnginePage'
import { LookPage } from './settings/LookPage'
import { ModelsPage } from './settings/models/ModelsPage'
import { NotesPage } from './settings/NotesPage'
import { NoticesPage } from './settings/NoticesPage'
import { RecurringPage } from './settings/recurring/RecurringPage'
import { UsagePage } from './settings/usage/UsagePage'
import { WorkdirPage } from './settings/WorkdirPage'

const PAGES = {
  models: ModelsPage,
  usage: UsagePage,
  workdir: WorkdirPage,
  notices: NoticesPage,
  recurring: RecurringPage,
  notes: NotesPage,
  engine: EnginePage,
  look: LookPage,
  about: AboutPage,
} as const
type Group = keyof typeof PAGES
/** Addresses the app gave out before these pages took their groups in. */
const WAS: Record<string, Group> = { setup: 'models', connectors: 'models', limits: 'usage', notifications: 'notices', appearance: 'look' }
/** Asked in the lists' own words only: `?group=constructor` is no page. */
const has = (list: object, v: string): boolean => Object.prototype.hasOwnProperty.call(list, v)
const groupOf = (v: string): Group => (has(PAGES, v) ? (v as Group) : has(WAS, v) ? WAS[v] : 'models')

/** Settings: one page for each group (`/settings?group=<id>`), Models when none is named. */
export function SettingsScreen(): ReactElement {
  const asked = useSearchParams()[0].get('group') ?? ''
  const Open = PAGES[groupOf(asked)]
  return <Open />
}
