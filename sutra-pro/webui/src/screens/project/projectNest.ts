import type { NodeStateWire, ProjectNode } from '../../api/project'
import { nodeName } from '../../api/project'
import type { MapWorkflow } from '../../api/runMap'
import type { State } from '../../components/ui/Mark'
import { stateOfKids } from '../team/map/nest'
import type { Nest, NestNode } from '../team/map/nest'
import type { Hand } from '../team/run/hands'
import { ACTIVE, clean } from '../../lib/projectText'

/** The project as circles: one for each step, and in it the tree of the team that has the step, exactly as the team's own page draws it. The id of a
 *  step stands in front of every id and path of its team ("nd_1/W-4"), because each team counts its workflows from W1 and names its files itself. */

/** One step with what its team recorded. */
export interface TeamPart {
  node: ProjectNode
  name: string
  /** The team's own tree; null while it has no run, or when the step is no team's work. */
  nest: Nest | null
  /** Its team asked you something. */
  asks: boolean
  /** The steps that it goes on from and that are not finished. */
  waits: readonly string[]
  /** What it recorded could not be read. */
  lost?: boolean
}

export const under = (key: string, id: string): string => (id ? `${key}/${id}` : '')
/** "nd_1/W-4" as the step and what is asked for in it. The step alone has an empty second half. */
export function split(id: string): { key: string; id: string } {
  const at = id.indexOf('/')
  return at < 0 ? { key: id, id: '' } : { key: id.slice(0, at), id: id.slice(at + 1) }
}

const STATE: Record<NodeStateWire, State> = {
  planned: 'next', ready: 'next', queued: 'next',
  awaiting_approval: 'next', awaiting_system: 'next',
  leased: 'live', running: 'live', handing_off: 'live',
  done: 'done', failed: 'bad', expired: 'bad', cancelled: 'stop',
}
/** The server holds every step of a plan while one thing of it waits for a yes. Only the step that a question names needs you. */
const HELD: readonly NodeStateWire[] = ['awaiting_approval', 'awaiting_system']

/** A team that you stopped before it began can still begin: "Go on" lets it. One whose team before it did not finish, or that you said no to, is left out. */
const ownState = (n: ProjectNode): State => (n.state === 'cancelled' && !n.run_id && !/step it needed|you said no|^(stopped: )?waiting task/i.test(clean(n.failure_reason)) ? 'next' : STATE[n.state])

const listed = (names: readonly string[]): string => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`)

/** What a step says while no workflow of it can. */
function saysOf({ node, waits, asks, lost }: TeamPart): string {
  if (lost) return 'could not be read'
  if (asks) return 'needs you'
  switch (ownState(node)) {
    case 'live':
      return node.role === 'reviewer' ? 'at work' : 'is planning'
    case 'done':
      return 'done'
    case 'bad':
      return node.state === 'expired' ? 'ran out of time' : 'did not finish'
    case 'stop':
      return node.run_id ? 'stopped' : 'left out'
    default:
      return waits.length ? `waits for ${listed(waits)}` : HELD.includes(node.state) ? 'waits for your yes' : 'not started'
  }
}

/** The state of a team's circle. Its workflows speak for it, except where the project knows more: a question, or a team that broke off. */
function stateOfTeam({ node, asks }: TeamPart, kids: readonly NestNode[]): State {
  const own = ownState(node)
  if (asks) return 'ask'
  if (kids.length === 0) return own
  const inside = stateOfKids(kids)
  if (own === 'bad' || own === 'stop') return own
  // a check that failed is being fixed, and a workflow that a close of the app cut off is taken up again
  if (own === 'live' && inside !== 'ask' && inside !== 'wait') return 'live'
  return inside
}

export const moved = (key: string, w: MapWorkflow): MapWorkflow => ({
  ...w,
  id: under(key, w.id),
  reads: w.reads.map((id) => under(key, id)),
  later: under(key, w.later),
  revises: under(key, w.revises),
  files: w.files.map((f) => ({ ...f, path: under(key, f.path) })),
  given: w.given.map((path) => under(key, path)),
})

export function buildProjectNest(title: string, parts: readonly TeamPart[]): Nest {
  const byId = new Map<string, NestNode>()
  const keep = (n: NestNode): NestNode => {
    for (const k of n.kids) k.parent = n
    byId.set(n.id, n)
    return n
  }
  const graft = (key: string, n: NestNode): NestNode => keep({ ...n, id: under(key, n.id), flow: n.flow && moved(key, n.flow), parent: null, kids: n.kids.map((k) => graft(key, k)) })
  const kids = parts.map((p): NestNode => {
    const inside = p.nest?.root.kids.map((k) => graft(p.node.id, k)) ?? []
    return keep({
      id: p.node.id, kind: p.node.role === 'reviewer' ? 'step' : 'team', flow: null, tag: '', name: p.name, state: stateOfTeam(p, inside), parent: null, kids: inside,
      total: p.nest?.root.total ?? 0, done: p.nest?.root.done ?? 0,
      ...(inside.length ? {} : { says: saysOf(p) }),
    })
  })
  const sum = (of: 'total' | 'done'): number => kids.reduce((a, k) => a + k[of], 0)
  return { root: keep({ id: 'run', kind: 'run', flow: null, tag: '', name: title, state: stateOfKids(kids), parent: null, kids, total: sum('total'), done: sum('done') }), byId }
}

/** The steps of a project in the order of its plan. The planner is none: it wrote them. */
export const stepsOf = (nodes: readonly ProjectNode[]): ProjectNode[] => nodes.filter((n) => n.role !== 'planner')

/** What a step is called: by the team that has it. A team with two steps is told apart by what each is for. */
export function stepNames(steps: readonly ProjectNode[], teamName: (dept: string) => string): Map<string, string> {
  const name = (n: ProjectNode): string => (n.role === 'reviewer' ? 'The check of the whole' : (n.dept_id && teamName(n.dept_id)) || nodeName(n))
  const all = steps.map(name)
  return new Map(steps.map((n, i) => [n.id, all.filter((x) => x === all[i]).length > 1 ? nodeName(n) : (all[i] as string)]))
}

/** The names of the unfinished steps that `node` goes on from. */
export const waitsOf = (node: ProjectNode, steps: readonly ProjectNode[], names: ReadonlyMap<string, string>): string[] =>
  (node.depends_on ?? []).flatMap((id) => {
    const before = steps.find((s) => s.id === id)
    return before && before.state !== 'done' ? [names.get(id) as string] : []
  })

/** The builders of all teams, numbered together: the first who was needed is Builder 1, whichever team that was. */
export function projectHands(teams: ReadonlyArray<{ key: string; hands: ReadonlyMap<string, Hand> }>): ReadonlyMap<string, Hand> {
  const all = teams.flatMap(({ key, hands }) => [...hands].map(([id, hand]) => ({ id: under(key, id), hand }))).sort((a, b) => a.hand.from - b.hand.from)
  const free: number[] = [] // when each builder is free again
  return new Map(
    all.map(({ id, hand }) => {
      let i = free.findIndex((t) => t <= hand.from + 1) // a call's length is rounded: a second is no overlap
      if (i < 0) i = free.length
      free[i] = hand.to ?? Infinity
      return [id, { ...hand, builder: i + 1 }]
    }),
  )
}

export const isActive = (n: Pick<ProjectNode, 'state'>): boolean => ACTIVE.includes(n.state)
