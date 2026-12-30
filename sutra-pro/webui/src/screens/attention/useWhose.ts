import { useCallback } from 'react'
import { useOwnProjects } from '../../hooks/useOwnProjects'
import { useProjects } from '../../hooks/useProjects'

/** Whose a line of Attention is: the name of the team, with its project in front when it is a part of one, "Website refresh, Words". A row that names its project says
 *  that one: the same teams can have worked for several. `now`: the row is about the work of now, so the project that the team is in now is the right one. */
export function useWhose(): (row: { deptId: string | null; deptName: string; projectId?: string | null }, now?: boolean) => string {
  const { nameOf } = useOwnProjects()
  const { rows } = useProjects()
  return useCallback(
    ({ deptId, deptName, projectId }, now = false) => {
      const project = rows.find((p) => p.id === projectId && p.teams > 1)?.name
      if (project) return project === deptName ? project : `${project}, ${deptName}`
      return (now && deptId && nameOf({ id: deptId, name: deptName })) || deptName || 'A project'
    },
    [nameOf, rows],
  )
}
