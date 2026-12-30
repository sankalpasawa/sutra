import type { ReactElement } from 'react'
import { PageView, pageOf } from '../team/page/PageView'
import { OfTeam, useProject } from './ProjectContext'
import { TeamSelect } from './TeamSelect'
import { split } from './projectNest'

/** The page that a team builds. When several of them build one, a choice stands over it. */
export function ProjectPage(): ReactElement {
  const { steps, teams, whole: { view, go } } = useProject()
  const made = steps.map((n) => n.id).filter((id) => pageOf(teams.get(id)?.made ?? null))
  const asked = split(view.at).key, step = made.includes(asked) ? asked : (made[0] ?? '')
  return (
    <OfTeam step={step} chooser={<TeamSelect value={step} of={made} onChange={(at) => go({ at })} label="Whose page" />}>
      <PageView key={step} />
    </OfTeam>
  )
}
