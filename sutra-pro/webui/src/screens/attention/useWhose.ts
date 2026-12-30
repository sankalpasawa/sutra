import { useCallback } from 'react'
import { useProjects } from '../../hooks/useProjects'

/** Whose a line of Attention is: the name of the team, and in front of it the project of several teams that its run is a part of, "Website refresh, Words". The
 *  row says which one: the same teams can work for several, and the one that a team is in by now is not always the one that asks. */
export function useWhose(): (row: { deptName: string; projectId?: string | null }) => string {
  const { rows } = useProjects()
  return useCallback(
    ({ deptName, projectId }) => {
      const project = rows.find((p) => p.id === projectId && p.teams > 1)?.name
      return [project !== deptName && project, deptName].filter(Boolean).join(', ') || 'A project'
    },
    [rows],
  )
}
