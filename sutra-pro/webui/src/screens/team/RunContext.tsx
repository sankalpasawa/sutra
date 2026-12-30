import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import type { DraftSeed } from '../../components/chat/Composer'
import type { DepartmentWire } from '../../api/orgTeams'
import type { RunMap } from '../../api/runMap'
import type { ArtifactList, ChatRow, TeamState } from '../../api/teamRun'
import type { Nest } from './map/nest'
import type { RunEvent } from './run/events'
import type { Hand } from './run/hands'
import type { Standing } from './run/standing'
import type { TeamAskList } from './useTeamAsks'

/** The views of a run, in the middle of the page. */
export type RunTab = 'result' | 'map' | 'page' | 'plan' | 'files'
/** What can stand at the right of a run, one at a time. */
export type SideName = 'chat' | 'activity' | 'decisions' | 'earlier' | 'workflow' | 'agent'

/** Where you are in a run. All of it stands in the address, so a link, a reload and the Back button land on the same picture:
 *  `/team/<team>?run=<saved run>&tab=map&at=W-4&side=workflow&of=W-4&file=<path>`. */
export interface RunView {
  tab: RunTab
  /** The circle that the map stands in (an id of the Nest), '' for the whole run. */
  at: string
  /** The files of that circle are open: its diamonds, what they were made from, who reads them. */
  through: boolean
  side: SideName | ''
  /** Which workflow, agent or earlier run the side is about. */
  of: string
  /** The file that is open on the Files tab. */
  file: string
}

/** One run, read once for the whole page and shared by its views. */
export interface Run {
  deptId: string
  name: string
  dept: DepartmentWire
  /** A saved run's id; undefined for the run of now. */
  run: string | undefined
  state: TeamState
  chat: ChatRow[]
  asks: TeamAskList
  archived: boolean
  /** The recorded map, null while it is read or when it could not be read (`mapError` then says why, in plain words). */
  map: RunMap | null
  mapError: string
  /** The same map as circles. The map, the plan, the headline and the strip count with this one tree. */
  nest: Nest | null
  /** What the record says about each workflow at work or finished: which builder, from when to when, and for how much (hands.ts). */
  hands: ReadonlyMap<string, Hand>
  /** How the run stands in one word and one sentence (standing.ts). */
  standing: Standing
  /** The results and papers of the run (`GET /api/artifacts`); null until they are read. */
  made: ArtifactList | null
  view: RunView
  /** Changes the address: only the parts that are named. A step into a circle can be taken back with the Back button; the rest replaces the entry. */
  go: (to: Partial<RunView>) => void
  /** Puts words for the page's headline in place of its own while a circle is open, or while messages wait to go out (null: the page's own again). */
  setHeadline: (h: { h1: string; sub: string } | null) => void
  /** Opens the chat with these words in its box. Nothing is sent: you read them, change them, and send them yourself. */
  ask: (text: string) => void
  asked: DraftSeed | null
  reload: () => void
  /** Call it when the run was told to go on (after "Go on", or with your answer): its plan and what is built stay on the page until it works again.
   *  `anew`: it begins from the beginning, so nothing of the run before stays. */
  expect: (answer?: string, anew?: boolean) => void
  /** The answer you just gave, until the run goes on with it or asks again; '' for none. */
  answered: string
  /** Only in a project of several teams: the team whose run this is, for a sentence that names one of its workflows. */
  team?: string
  /** Only there: the box that chooses whose run a panel shows. */
  chooser?: ReactNode
  /** Only for the project as a whole: what happened in all of its teams, the newest first. */
  events?: RunEvent[]
  /** Only for the project as a whole: how many files each of its teams made, by the team's circle. */
  teamFiles?: ReadonlyMap<string, number>
  /** Only for the project as a whole: how long its teams worked, in seconds. */
  worked?: number | null
}

export const RunContext = createContext<Run | null>(null)

export function useRun(): Run {
  const run = useContext(RunContext)
  if (!run) throw new Error('useRun is for parts of the run page')
  return run
}
