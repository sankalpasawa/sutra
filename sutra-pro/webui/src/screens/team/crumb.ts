/** The crumb above a page's title: the section the team is filed under, then the team ("Clients / sutra-pulse"). The team page and the
 *  project page share it. It names where the page sits, so it never repeats the title: a part that reads the same as the title is left
 *  out, and with nothing left there is no crumb. */
import { sectionOfTeam } from '../../api/sections'
import type { SectionsDoc } from '../../api/sections'
import type { TeamRow } from '../../api/orgTeams'
import { useSectionsStore } from '../../hooks/useSections'
import { useTeamList } from '../../hooks/useTeamList'

/** What the sidebar calls the projects that are in no section. */
export const UNFILED = 'All projects'

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Pure: the crumb of a team, or '' when there is none. `sections` is null until the sections are read (then only the team shows). */
export function crumbOf(teamId: string | undefined, teams: readonly TeamRow[], sections: SectionsDoc | null, title: string): string {
  const team = teamId ? teams.find((t) => t.id === teamId) : undefined
  if (!teamId || !team) return ''
  const filed = sections ? sectionOfTeam(sections, teamId) : null
  const section = sections ? (sections.sections.find((s) => s.id === filed)?.name ?? UNFILED) : ''
  return [section, team.name].filter((part) => part !== '' && !same(part, title)).join(' / ')
}

/** The crumb of a team page or project page, read from the shared team list and the owner's sections. */
export function useCrumb(teamId: string | undefined, title: string): string {
  const { teams } = useTeamList()
  const sections = useSectionsStore()
  return crumbOf(teamId, teams, sections.status === 'ready' ? sections.doc : null, title)
}
