/** The header's live line: one sentence for who is doing what on which step ("Pulse is working on “Build the site” · The reviewer is
 *  checking “Collect the notes”"). Pure: the rows the page already holds go in, words come out; no read, no clock, no id in the words.
 *
 *  Both pages draw it. The project page names the steps that run now (its nodes: a worker by its team, the reviewer by its role);
 *  the team page names the people at work (its parts being made, else the step the run is on). The states, first match wins:
 *
 *    finished     the project or the run is over (done, stopped, failed)
 *    paused       the owner paused it
 *    asking       something waits on the owner's answer
 *    working      at least one step is running: every one named, at most two, then "and N more"
 *    planning     the plan is being written
 *    idle         running, but no step is running this moment */
import type { ProjectNode, ProjectSnapshot } from '../../api/project'
import { nodeName } from '../../api/project'
import type { ChatRow, PersonKey, TeamState } from '../../api/teamRun'
import { PERSONAS, plain } from '../team/persona'
import { STEP_PERSON, STEP_WORDS } from '../team/crew'
import { isFailed, isReady, isRunning, needsYou, phase } from '../team/phase'
import type { TeamAsks } from '../team/phase'
import { ACTIVE, FINAL, clean } from './projectText'
import { quietLine } from './quiet'
import type { QuietByTeam } from './quiet'

export type LiveKind = 'working' | 'asking' | 'paused' | 'planning' | 'idle' | 'done' | 'stopped' | 'failed'

export interface LiveLine {
  kind: LiveKind
  text: string
}

/** How many agents the line names before it says "and N more". */
export const NAMED = 2

/** "A · B" for two, "A · B and 3 more" for five. */
export function joinNamed(parts: string[]): string {
  if (parts.length <= NAMED) return parts.join(' · ')
  const rest = parts.length - NAMED
  return `${parts.slice(0, NAMED).join(' · ')} and ${rest} more`
}

const quoted = (name: string): string => `“${name}”`
const lower = (s: string): string => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** The project page's line. `teamName` is the display name of a team id ('' when it has none yet): a running worker is named by its team. */
export function projectLiveLine(snapshot: ProjectSnapshot, teamName: (dept: string) => string = () => '', quiet: QuietByTeam = {}): LiveLine {
  const p = snapshot.project
  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const done = steps.filter((n) => n.state === 'done').length
  if (FINAL.indexOf(p.status) >= 0) {
    if (p.status === 'done') return { kind: 'done', text: steps.length > 0 ? `All ${steps.length} ${steps.length === 1 ? 'part is' : 'parts are'} done` : 'Finished' }
    if (p.status === 'done_with_open_items') return { kind: 'done', text: `Finished, with ${steps.length - done} ${steps.length - done === 1 ? 'part' : 'parts'} left open` }
    return p.status === 'stopped' ? { kind: 'stopped', text: 'Stopped' } : { kind: 'failed', text: 'Could not finish' }
  }
  if (p.paused === true) return { kind: 'paused', text: 'Paused' }
  const asking = (snapshot.questions ?? []).length > 0 || (snapshot.cards ?? []).length > 0 || (snapshot.system_cards ?? []).length > 0 || p.status === 'awaiting_approval'
  if (asking) return { kind: 'asking', text: 'Waiting for your answer' }
  if (p.status === 'planning') return { kind: 'planning', text: 'Planning the parts' }

  const nothing = quietLine(snapshot, quiet)
  if (nothing) return { kind: 'idle', text: nothing } // D611: steps are under way on paper, but no agent is active: the team page's own sentence, never "is working on"

  const byId = new Map(steps.map((n) => [n.id, n] as [string, ProjectNode]))
  const planDept = new Map<string, string>()
  const plan = (snapshot.caps as { plan?: Array<{ ref?: unknown; dept?: unknown }> } | undefined)?.plan
  for (const s of Array.isArray(plan) ? plan : []) if (typeof s?.ref === 'string' && typeof s?.dept === 'string') planDept.set(s.ref, s.dept)

  const doing: string[] = []
  for (const n of steps) {
    if (ACTIVE.indexOf(n.state) < 0) continue
    if (n.role === 'reviewer') {
      const under = (n.depends_on ?? []).map((id) => byId.get(id)).filter((x): x is ProjectNode => !!x).map((x) => quoted(nodeName(x)))
      doing.push(`The reviewer is checking ${under.length > 0 ? under.join(', ') : 'the work'}`)
    } else {
      const team = clean(teamName(planDept.get(clean(n.plan_ref)) ?? ''))
      doing.push(`${team || 'A step'} is working on ${quoted(nodeName(n))}`)
    }
  }
  if (doing.length > 0) return { kind: 'working', text: joinNamed(doing) }
  return { kind: 'idle', text: 'Getting the next step ready' }
}

/** The team page's line: the people at work, each with what they make ("Mira is writing hero copy · Dev is building the form"); when the
 *  run names nobody (reading the request, a step with no words), the page's own sentence of where the run is. */
export function teamLiveLine(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): LiveLine {
  const sentence = phase(s, chat, asks)
  if (isFailed(s)) return { kind: 'failed', text: sentence }
  if (isReady(s)) return { kind: 'done', text: sentence }
  // something waits on the owner (the page's own sentence says so, running or not): a saved run only remembers that it did
  if (needsYou(s, chat, asks).length > 0) return { kind: s.saved ? 'idle' : 'asking', text: sentence }
  if (!isRunning(s)) return { kind: 'idle', text: sentence }
  if (s.quietS !== null) return { kind: 'idle', text: sentence } // D611: running, but nothing is active: the sentence says "Waiting" and for how long
  const said = new Set<PersonKey>()
  const doing: string[] = []
  for (const part of s.parts) {
    if (part.st !== 'doing' || said.has(part.person)) continue
    said.add(part.person)
    doing.push(`${PERSONAS[part.person].name} is ${PERSONAS[part.person].verb} ${lower(plain(part.name))}`)
  }
  const step = STEP_PERSON[s.step]
  if (doing.length === 0 && step && STEP_WORDS[s.step]) doing.push(`${PERSONAS[step].name} is ${lower(STEP_WORDS[s.step])}`)
  return doing.length > 0 ? { kind: 'working', text: joinNamed(doing) } : { kind: 'working', text: sentence }
}
