import { useMemo } from 'react'
import type { TeamRow } from '../api/orgTeams'
import { placed } from '../components/shell/projectRows'
import type { ProjectRow } from '../components/shell/projectRows'
import { teamRoute } from '../lib/routes'
import { useProjects } from './useProjects'
import { useSectionsStore } from './useSections'
import { useTeamList } from './useTeamList'
import type { TeamListState } from './useTeamList'

interface OwnProjects extends TeamListState {
  /** The projects of several teams. */
  plans: ProjectRow[]
  /** The teams that are a project of their own. */
  alone: TeamRow[]
  /** What a team is called where a list has every team: a part of a project has that project before its own name, "Website refresh, Words". */
  nameOf: (team: { id: string; name: string }) => string
}

/** Every team (`useTeamList`), and the owner's projects as the sidebar has them. Each list that offers projects asks here, so that no part of a project looks
 *  like one. */
export function useOwnProjects(): OwnProjects {
  const projects = useProjects()
  const list = useTeamList()
  const { doc } = useSectionsStore()
  return useMemo(() => {
    const at = placed(projects.rows, list.teams, doc, projects.status === 'loading')
    const whole = new Map(at.plans.flatMap((p) => (p.inside ?? []).map((to) => [to, p.name] as const)))
    return { ...list, ...at, nameOf: (t) => [whole.get(teamRoute(t.id)), t.name].filter(Boolean).join(', ') }
  }, [projects, list, doc])
}
