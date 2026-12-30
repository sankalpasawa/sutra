import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import type { AuditRow, NodeMessage, ProjectNode, ProjectSnapshot } from '../../api/project'
import { RunContext } from '../team/RunContext'
import type { Run } from '../team/RunContext'
import type { ProjectAsk } from './projectAsks'
import type { TeamPart } from './projectNest'
import type { TeamRead } from './useTeams'

/** A project of several teams, read once for its whole page. What it has in common with one run stands in `whole`, in the shape of a run: the map, the
 *  headline and the lines at the foot are drawn from it. What only one team can answer (a workflow, a file, an agent) is asked through that team's own run. */
export interface Project {
  id: string
  name: string
  snapshot: ProjectSnapshot
  audit: AuditRow[]
  messages: NodeMessage[]
  /** The steps in the order of the plan, without the planner, and what each is called. */
  steps: ProjectNode[]
  names: ReadonlyMap<string, string>
  parts: TeamPart[]
  teams: ReadonlyMap<string, TeamRead>
  /** The teams have been read for the first time. */
  ready: boolean
  /** The steps whose team could not be read: they are in no number of the page. */
  lost: readonly string[]
  asks: ProjectAsk[]
  /** The whole project, as a run. */
  whole: Run
  /** The run of the team that has this step; null while it has not begun. */
  runOf: (step: string) => Run | null
  /** Whose chat stands at the right, and how another one is chosen: '' is the first team's. */
  chatOf: string
  setChat: (step: string) => void
  reload: () => void
}

export const ProjectContext = createContext<Project | null>(null)
export function useProject(): Project {
  const project = useContext(ProjectContext)
  if (!project) throw new Error('useProject is for parts of the page of a project')
  return project
}

/** Whatever stands in it is about one team: the parts of a run's page work in it as they do on the team's own page. */
export function OfTeam({ step, chooser, children, empty = null }: { step: string; chooser?: ReactNode; children: ReactNode; empty?: ReactNode }): ReactNode {
  const run = useProject().runOf(step)
  return run ? <RunContext.Provider value={chooser ? { ...run, chooser } : run}>{children}</RunContext.Provider> : empty
}
