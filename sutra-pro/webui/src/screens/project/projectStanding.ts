import type { ProjectNode, ProjectSnapshot } from '../../api/project'
import type { State } from '../../components/ui/Mark'
import { howLong } from '../../lib/when'
import { flowsIn } from '../team/map/nest'
import type { Nest } from '../team/map/nest'
import type { Kind, Standing } from '../team/run/standing'
import { several } from '../team/side/words'
import { isHeld } from './projectAsks'
import type { ProjectAsk } from './projectAsks'
import { isActive } from './projectNest'
import { sentence, stopWords } from './projectText'
import type { TeamRead } from './useTeams'

export interface Facts {
  snapshot: ProjectSnapshot
  steps: readonly ProjectNode[]
  names: ReadonlyMap<string, string>
  nest: Nest
  teams: ReadonlyMap<string, TeamRead>
  asks: readonly ProjectAsk[]
}

/** How long nobody of any team has been at work, when that is so (D611); null while one of them is, or while nothing should be. */
export function quietOf({ snapshot: { project }, steps, teams }: Pick<Facts, 'snapshot' | 'steps' | 'teams'>): number | null {
  if (project.paused || project.status !== 'running') return null
  const at = steps.filter(isActive).map((n) => teams.get(n.id)?.state?.quietS ?? null)
  return at.length > 0 && at.every((s) => s !== null) ? Math.min(...(at as number[])) : null
}

/** "1 of 19 workflows needs you.", or the names of the steps when no workflow is known to wait. Something else can wait beside a workflow (a permission):
 *  then it is the things that are counted. */
function needs({ nest, names, asks }: Facts): string {
  const flows = flowsIn(nest.root).filter((n) => n.state === 'ask').length
  if (flows > 0 && asks.length > flows) return `${asks.length} things need you.`
  if (flows > 0) return `${flows} of ${several(nest.root.total, 'workflow')} ${flows === 1 ? 'needs' : 'need'} you.`
  const who = [...new Set(asks.map((a) => names.get(a.step) ?? '').filter(Boolean))]
  if (who.length === 0) return 'The project needs you.'
  return who.length === 1 ? `${who[0]} needs you.` : who.length === 2 ? `${who.join(' and ')} need you.` : `${who.length} teams need you.`
}

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** How a project of several teams stands, in one word and one sentence. The counts are those of its circles. */
export function projectStanding(f: Facts): Standing {
  const { snapshot, steps, names, nest, teams, asks } = f, { project } = snapshot
  const { total, done } = nest.root
  const title = project.title || 'The project'
  const built = total ? `${done} of ${several(total, 'workflow')} built.` : ''
  const stay = total ? `${done} of ${several(total, 'workflow')} ${done === 1 ? 'is' : 'are'} built and safe.` : 'Nothing is lost.'
  const crew = [...teams.values()].reduce((n, t) => n + (t.state?.status === 'running' ? t.state.live.filter((l) => /^W-/.test(l.key)).length : 0), 0)
  const working = steps.filter(isActive)
  const checking = project.status === 'reviewing' || (working.length > 0 && working.every((n) => n.role === 'reviewer'))
  const step = steps.length === 0 || (total === 0 && done === 0) ? 1 : total > 0 && done === total ? 3 : 2
  const say = (kind: Kind, badge: State, word: string, h1: string, sub: string, at = checking ? 3 : step): Standing => ({ kind, badge, word, h1, sub: sub.trim(), step: at })

  if (project.status === 'done') return say('ready', 'done', 'Ready', `${title} is ready.`, total ? `All ${several(done, 'workflow')} are built.` : '', 5)
  if (project.status === 'done_with_open_items') {
    const open = steps.filter((n) => n.state !== 'done').map((n) => names.get(n.id) as string)
    return say('ready', 'done', 'Ready', `${title} is done, with something left open.`, `${open.length ? `${listed(open)} did not finish. ` : ''}${built}`, 5)
  }
  if (project.status === 'stopped') return say('stopped', 'stop', 'Stopped', sentence(stopWords(project.stop_reason, null) || 'It was stopped'), stay)
  if (project.status === 'failed') {
    const broke = steps.find((n) => n.state === 'failed' || n.state === 'expired')
    const why = sentence(stopWords(broke?.failure_reason || project.stop_reason, project))
    return say('crashed', 'bad', 'Stopped', 'It could not be finished.', `${why ? `${broke ? `${names.get(broke.id)}: ` : ''}${why} ` : ''}${stay}`)
  }
  if (asks.length > 0) {
    const others = working.some((n) => !asks.some((a) => a.step === n.id)) || crew > 0
    const then = isHeld(snapshot) ? 'It is held until you have answered.' : others ? 'Everything that does not wait for your answer goes on.' : 'It goes on when you have answered.'
    return say('asks', 'ask', 'Needs you', needs(f), `${done ? `${done} ${done === 1 ? 'is' : 'are'} built. ` : ''}${then}`)
  }
  if (project.paused) return say(working.length ? 'working' : 'stopped', 'stop', 'Paused', 'It is paused.', `${working.length ? `${listed(working.map((n) => names.get(n.id) as string))} ${working.length === 1 ? 'finishes' : 'finish'} what ${working.length === 1 ? 'it has' : 'they have'} in hand. ` : ''}No other team begins until you go on. ${built}`)
  const quiet = quietOf(f)
  if (quiet !== null) return say('working', 'wait', 'Waiting', 'Nothing moves at the moment.', `No one has been at work for ${howLong(quiet)}. ${built}`)
  if (steps.length === 0) return say('working', 'live', 'Working', 'Planning the work.', 'The Planner decides which teams are needed.', 1)
  if (checking) return say('working', 'live', 'Working', 'The work is being checked.', built)
  const plans = working.filter((n) => (nest.byId.get(n.id)?.total ?? 0) === 0)
  if (crew > 0) return say('working', 'live', 'Working', `${several(crew, 'builder')} ${crew === 1 ? 'is' : 'are'} at work.`, `${built} Nothing needs you.`)
  if (plans.length > 0) return say('working', 'live', 'Working', `${listed(plans.map((n) => names.get(n.id) as string))} ${plans.length === 1 ? 'plans its' : 'plan their'} work.`, `${built} Nothing needs you.`)
  return say('working', 'live', 'Working', working.length ? 'The next work is being handed out.' : 'The next team is about to begin.', built)
}
