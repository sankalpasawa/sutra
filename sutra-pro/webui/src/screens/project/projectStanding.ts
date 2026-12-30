import type { ProjectNode, ProjectSnapshot } from '../../api/project'
import type { State } from '../../components/ui/Mark'
import { howLong } from '../../lib/when'
import { clip } from '../reports/words'
import { flowsIn } from '../team/map/nest'
import type { Nest } from '../team/map/nest'
import { atWorkIn } from '../team/run/hands'
import type { Hand } from '../team/run/hands'
import type { Kind, Standing } from '../team/run/standing'
import { isHeld } from './projectAsks'
import type { ProjectAsk } from './projectAsks'
import { isActive } from './projectNest'
import { small, stopWords } from '../../lib/projectText'
import { listed, sentence, several } from '../../lib/words'
import type { TeamRead } from './useTeams'

export interface Facts {
  snapshot: ProjectSnapshot
  steps: readonly ProjectNode[]
  names: ReadonlyMap<string, string>
  nest: Nest
  teams: ReadonlyMap<string, TeamRead>
  hands: ReadonlyMap<string, Hand>
  asks: readonly ProjectAsk[]
  /** The steps whose team could not be read. */
  lost: readonly string[]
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

const unmet = (t: TeamRead | undefined): string[] => t?.state?.verdicts.filter((v) => !v.met).map((v) => v.text) ?? []
/** The teams that ended although not everything that was asked for is met. */
export const leftOpen = (steps: readonly ProjectNode[], teams: ReadonlyMap<string, TeamRead>): ProjectNode[] =>
  steps.filter((n) => n.state === 'done' && (unmet(teams.get(n.id)).length > 0 || /^Done with open items/.test(teams.get(n.id)?.state?.outcome ?? '')))
/** What they left open: the thing itself when it is one, else which teams. */
function openWords(open: readonly ProjectNode[], { names, teams }: Facts): string {
  const things = open.flatMap((n) => unmet(teams.get(n.id)))
  if (open.length === 0) return ''
  return `${listed(open.map((n) => names.get(n.id) as string))} left ${open.length === 1 && things.length === 1 ? `one thing open: ${sentence(clip(things[0] as string, 90))}` : open.length === 1 && things.length > 1 ? `${things.length} things open.` : 'something open.'} `
}

const isOut = (n: ProjectNode): boolean => n.state === 'failed' || n.state === 'expired' || (n.state === 'cancelled' && Boolean(n.run_id))
/** The teams that come after one of these, straight or behind others, and that will not begin now. */
function after(lost: readonly ProjectNode[], steps: readonly ProjectNode[]): ProjectNode[] {
  const gone = new Set(lost.map((n) => n.id))
  for (let had = 0; had < gone.size; ) {
    had = gone.size
    for (const n of steps) if (n.depends_on?.some((id) => gone.has(id))) gone.add(n.id)
  }
  return steps.filter((n) => gone.has(n.id) && !lost.includes(n) && !n.run_id && n.state !== 'done')
}
const YOU = 'You stopped it'
/** Why a team ended. The program that closes after your Stop can leave an error as its reason: that you asked for the stop counts. */
export const whyEnded = (n: ProjectNode | undefined, project: ProjectSnapshot['project']): string => (n?.stopped_by === 'owner' ? YOU : stopWords(n?.failure_reason, project))

/** A team of a project that goes on broke off, or you stopped it: which one, why, and who waited for it. '' while all of them are well. */
function lossOf({ snapshot: { project }, steps, names }: Facts): { broke: string; stopped: string; then: string } {
  const lost = steps.filter(isOut), called = (list: readonly ProjectNode[]): string => listed(list.map((n) => names.get(n.id) as string))
  const yours = lost.filter((n) => whyEnded(n, project) === YOU), broken = lost.filter((n) => !yours.includes(n)), late = after(lost, steps)
  const why = broken.length === 1 ? whyEnded(broken[0], project) : ''
  return {
    broke: broken.length ? `${called(broken)} broke off${why ? `: ${small(why)}` : ''}.` : '',
    stopped: yours.length ? `You stopped ${called(yours)}.` : '',
    then: late.length ? `${called(late)} will not begin.` : '',
  }
}

/** How a project of several teams stands, in one word and one sentence. The counts are those of its circles. */
export function projectStanding(f: Facts): Standing {
  const { snapshot, steps, names, nest, teams, hands, asks, lost } = f, { project } = snapshot
  const { total, done } = nest.root
  const title = project.title || 'The project'
  const built = total ? `${done} of ${several(total, 'workflow')} built.` : ''
  const stay = total ? `${done} of ${several(total, 'workflow')} ${done === 1 ? 'is' : 'are'} built and safe.` : 'Nothing is lost.'
  // until the map of a team is read, its own list says who is at work
  const crew = [...teams.values()].reduce((n, t) => n + (!t.map && t.state?.status === 'running' ? t.state.live.filter((l) => /^W-/.test(l.key)).length : 0), atWorkIn(nest, hands).length)
  const working = steps.filter(isActive)
  const checking = project.status === 'reviewing' || (working.length > 0 && working.every((n) => n.role === 'reviewer'))
  // Build is behind the project only when every team that is still to do its part has planned it and built it
  const unplanned = steps.some((n) => n.role !== 'reviewer' && !['done', 'failed', 'expired', 'cancelled'].includes(n.state) && !nest.byId.get(n.id)?.total && !lost.includes(n.id))
  const step = steps.length === 0 || (total === 0 && done === 0) ? 1 : total > 0 && done === total && !unplanned ? 3 : 2
  const say = (kind: Kind, badge: State, word: string, h1: string, sub: string, at = checking ? 3 : step): Standing => ({ kind, badge, word, h1, sub: sub.trim(), step: at })

  if (project.status === 'done') return say('ready', 'done', 'Ready', `${title} is ready.`, total ? `All ${several(done, 'workflow')} are built.` : '', 5)
  if (project.status === 'done_with_open_items') {
    const missing = steps.filter((n) => n.state !== 'done').map((n) => names.get(n.id) as string)
    return say('ready', 'done', 'Something left open', `${title} is done, with something left open.`, `${missing.length ? `${listed(missing)} did not finish. ` : ''}${openWords(leftOpen(steps, teams), f)}${built}`, 4)
  }
  if (project.status === 'stopped') return say('stopped', 'stop', 'Stopped', sentence(stopWords(project.stop_reason, null) || 'It was stopped'), stay)
  if (project.status === 'failed') {
    const broke = steps.find((n) => (n.state === 'failed' || n.state === 'expired') && whyEnded(n, project) !== YOU)
    // the server calls it failed when no team finished, also when that was your doing
    if (!broke && steps.some((n) => isOut(n) && whyEnded(n, project) === YOU)) return say('stopped', 'stop', 'Stopped', `${YOU}.`, stay)
    const why = sentence(stopWords(broke?.failure_reason || project.stop_reason, project))
    return say('crashed', 'bad', 'Stopped', 'It could not be finished.', `${why ? `${broke ? `${names.get(broke.id)}: ` : ''}${why} ` : ''}${stay}`)
  }
  const { broke, stopped, then: late } = lossOf(f), loss = [broke, stopped, late].filter(Boolean).map((t) => `${t} `).join('')
  if (asks.length > 0) {
    const others = working.some((n) => !asks.some((a) => a.step === n.id)) || crew > 0
    const then = isHeld(snapshot) ? 'It is held until you have answered.' : project.paused ? 'It is paused: no other team begins until you go on.' : others ? 'Everything that does not wait for your answer goes on.' : 'It goes on when you have answered.'
    return say('asks', 'ask', 'Needs you', needs(f), `${loss}${done ? `${done} ${done === 1 ? 'is' : 'are'} built. ` : ''}${then}`)
  }
  if (project.paused) return say(working.length ? 'working' : 'stopped', 'stop', 'Paused', 'It is paused.', `${loss}${working.length ? `${listed(working.map((n) => names.get(n.id) as string))} ${working.length === 1 ? 'finishes' : 'finish'} what ${working.length === 1 ? 'it has' : 'they have'} in hand. ` : ''}No other team begins until you go on. ${built}`)
  const quiet = quietOf(f)
  if (quiet !== null) return say('working', 'wait', 'Waiting', 'Nothing moves at the moment.', `${loss}No one has been at work for ${howLong(quiet)}. ${built}`)
  // that a team is lost comes before what the others do
  if (broke) return say('working', 'live', 'Working', broke, `${stopped ? `${stopped} ` : ''}${late ? `${late} ` : ''}${working.length ? `${listed(working.map((n) => names.get(n.id) as string))} ${working.length === 1 ? 'goes' : 'go'} on. ` : ''}${built}`)
  if (steps.length === 0) return say('working', 'live', 'Working', 'Planning the work.', 'The Planner decides which teams are needed.', 1)
  if (checking) return say('working', 'live', 'Working', 'The work is being checked.', `${loss}${built}`)
  const plans = working.filter((n) => (nest.byId.get(n.id)?.total ?? 0) === 0 && !lost.includes(n.id))
  if (crew > 0) return say('working', 'live', 'Working', `${several(crew, 'builder')} ${crew === 1 ? 'is' : 'are'} at work.`, `${loss}${built} Nothing needs you.`)
  if (plans.length > 0) return say('working', 'live', 'Working', `${listed(plans.map((n) => names.get(n.id) as string))} ${plans.length === 1 ? 'plans its' : 'plan their'} work.`, `${loss}${built} Nothing needs you.`)
  const unread = working.some((n) => lost.includes(n.id))
  // all of it is built and a team is still at work: its Reviewer has it. A team that could not be read may still be building
  if (step === 3 && working.length > 0 && !unread) return say('working', 'live', 'Working', 'The work is being checked.', `${loss}${built}`)
  return say('working', 'live', 'Working', unread ? `${listed(working.map((n) => names.get(n.id) as string))} ${working.length === 1 ? 'is' : 'are'} at work.` : working.length ? 'The next work is being handed out.' : 'The next team is about to begin.', `${loss}${built}`)
}
