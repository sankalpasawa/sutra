import type { MapWorkflow, RunMap } from '../../../api/runMap'
import type { State } from '../../../components/ui/Mark'

/** The run as circles: every workflow of the record is one circle, and a circle holds others only where the record says that it does.
 *
 *    run       everything
 *    team      in a project of several teams (screens/project/projectNest.ts): one step of it, with the workflows of the team that has it
 *    step      in such a project: a step that is no team's work, like the check of the whole
 *    kind      the workflows of one kind of work (the plan's word for it); only when a level would hold more than CROWD circles
 *    split     what the planner cut one workflow into; the piece that kept the name joins the others. A piece that was cut again is a circle in it
 *    versions  a workflow with the ones that later took its place or fixed its work. It is one piece of work: the newest one speaks for it and counts
 *    flow      one workflow
 *
 *  Nothing here draws. The map, the plan and the headline of a run all count with this one tree, so they cannot say different things. */
export type NestKind = 'run' | 'team' | 'step' | 'kind' | 'split' | 'versions' | 'flow'

export interface NestNode {
  id: string
  kind: NestKind
  /** The workflow that this circle is, or the one that speaks for it; null for the run and for a kind of work. */
  flow: MapWorkflow | null
  /** "W4", '' for the run and for a kind of work. */
  tag: string
  name: string
  state: State
  parent: NestNode | null
  kids: NestNode[]
  /** The workflows inside that still count (one that was replaced does not), and how many of them are built. A workflow counts itself. */
  total: number
  done: number
  /** What it says of itself in a few words, when its state does not: a team that waits for another one, a check of the whole, a workflow that was given up. */
  says?: string
}

export interface Nest {
  root: NestNode
  byId: ReadonlyMap<string, NestNode>
}

/** What is happening now, which the saved records of a run cannot say. */
export interface Now {
  /** Workflows that an agent is at work on. */
  busy: ReadonlySet<string>
  /** Workflows that wait for an answer of yours. */
  asks: ReadonlySet<string>
  /** The run goes on. When it does not, nothing in it is at work. */
  live: boolean
  /** It goes on, and the server says that nobody has been at work in it for a while: what was begun waits. */
  quiet?: boolean
}

/** More circles than this on one level cannot carry their names at the size of a laptop. */
export const CROWD = 40

/** "W-4" as a person writes it. In a project of several teams the id has the team in front, which the tag leaves out. */
export const tagOf = (id: string): string => id.replace(/^(?:.*\/)?W-/, 'W')

/** A later workflow took its place: it is kept in the picture, and counts no more. */
const replaced = (w: MapWorkflow): boolean => w.later !== '' || w.status === 'superseded'

/** What a workflow says that is built while its program has not run with your real data. */
const REAL_RUN = 'built, waits for its run with your real data'
/** Such a one does not count as built, as the server counts it, and is not finished; but nobody has to build at it any more. */
export const awaits = (n: Pick<NestNode, 'says'>): boolean => n.says === REAL_RUN
/** Nothing is left to build at it: what reads it can begin. */
export const isMade = (n: Pick<NestNode, 'says' | 'state'>): boolean => n.state === 'done' || n.state === 'off' || awaits(n)

/** The state of one workflow. Green needs all three: it is built, no check of it failed, and it waits for no run with your real data. One whose check failed stays red while a builder fixes it; when the
 *  run is `finished`, the engine has taken what is built as it is. One that nobody could begin did not fail: it is not built. One that was cut off when the run was stopped did not fail either,
 *  and does not count once the server says that others did its work. */
export function stateOfFlow(w: MapWorkflow, now: Now, finished = false): State {
  if (replaced(w)) return 'off'
  if (now.asks.has(w.id)) return 'ask'
  if (w.unbuilt) return 'next'
  if (w.stopped) return w.notNeeded ? 'off' : 'stop'
  const built = w.awaitsRealRun ? 'next' : 'done'
  if (finished && w.status === 'done') return built
  if (w.checks.run > w.checks.passed || w.atoms === 'verify_failed' || w.status === 'failed') return 'bad'
  if (now.live && (now.busy.has(w.id) || w.status === 'running')) return now.quiet ? 'wait' : 'live'
  if (w.status === 'done') return built
  return w.status === 'running' ? 'stop' : 'next'
}

/** Somebody has begun on it and it is not built: at work, being fixed, or nothing has moved in it for a while. */
export const isBegun = (n: Pick<NestNode, 'state'>): boolean => n.state === 'live' || n.state === 'bad' || n.state === 'wait'

const WORST: readonly State[] = ['ask', 'bad', 'live', 'wait', 'stop', 'next']
/** What a circle with circles in it says: the most urgent state of those that still count, and done only when all of them are. */
export function stateOfKids(kids: readonly NestNode[]): State {
  const counted = kids.filter((k) => k.state !== 'off')
  if (counted.length === 0) return 'off'
  return WORST.find((s) => counted.some((k) => k.state === s)) ?? 'done'
}

const num = (id: string): number => Number(/\d+/.exec(id)?.[0] ?? Number.MAX_SAFE_INTEGER)

/** Workflows that the record ties together, because one took the place of another or fixed its work, are one piece of work. In the order of the plan. */
function chainsOf(flows: ReadonlyMap<string, MapWorkflow>): MapWorkflow[][] {
  const chain = new Map([...flows.values()].map((w) => [w.id, [w]]))
  for (const w of flows.values())
    for (const other of [w.later, w.revises]) {
      const mine = chain.get(w.id) as MapWorkflow[], theirs = chain.get(other)
      if (!theirs || theirs === mine) continue
      mine.push(...theirs)
      for (const x of theirs) chain.set(x.id, mine)
    }
  return [...new Set(chain.values())].map((c) => c.sort((a, b) => num(a.id) - num(b.id)))
}
/** The one that speaks for a piece of work: the newest that still counts. */
const newestOf = (chain: readonly MapWorkflow[]): MapWorkflow => chain.filter((w) => !replaced(w)).pop() ?? (chain[chain.length - 1] as MapWorkflow)

type Made = Omit<NestNode, 'parent' | 'total' | 'done' | 'tag'> & { tag?: string }
/** One workflow and all that was cut from it, in one cut or in several. */
interface Cut {
  id: string
  name: string
  workflow: string
  holds: string[]
  kids: Array<NestNode | Cut>
  up: Cut | null
}

export function buildNest(map: Pick<RunMap, 'workflows' | 'groups'> & Partial<Pick<RunMap, 'state'>>, title: string, now: Now): Nest {
  const byId = new Map<string, NestNode>()
  const make = (n: Made): NestNode => {
    const flow = n.kind === 'flow'
    const node: NestNode = {
      ...n,
      tag: n.tag ?? (n.flow ? tagOf(n.flow.id) : ''),
      parent: null,
      total: flow ? (n.state === 'off' ? 0 : 1) : n.kids.reduce((a, k) => a + k.total, 0),
      done: flow ? (n.state === 'done' ? 1 : 0) : n.kids.reduce((a, k) => a + k.done, 0),
    }
    for (const k of node.kids) k.parent = node
    byId.set(node.id, node)
    return node
  }

  const flows = new Map(map.workflows.map((w) => [w.id, w])), finished = /^Done/.test(map.state ?? '')
  const chains = chainsOf(flows), newest = new Map(chains.flatMap((c) => c.map((w) => [w.id, newestOf(c)])))
  // the workflow whose failure left `w` unbuilt: the way there goes through others that nobody could begin either
  const needs = (w: MapWorkflow, seen: Set<string>): MapWorkflow | undefined => {
    const before = w.reads.flatMap((id) => newest.get(id) ?? []).filter((x) => !seen.has(x.id) && seen.add(x.id))
    return before.find((x) => stateOfFlow(x, now, finished) === 'bad') ?? before.filter((x) => x.unbuilt).map((x) => needs(x, seen)).find(Boolean)
  }
  const said = (w: MapWorkflow, state: State): { state: State; says?: string } => {
    if (state === 'next' && w.status === 'done') return { state, says: REAL_RUN }
    if (state !== 'next' || !w.unbuilt) return { state }
    const on = needs(w, new Set([w.id]))
    return { state, says: on ? `needs ${tagOf(on.id)}` : 'not built' }
  }
  const leaf = (w: MapWorkflow): NestNode => make({ id: w.id, kind: 'flow', flow: w, name: w.name, kids: [], ...said(w, stateOfFlow(w, now, finished)) })

  // 1. A workflow with the ones that took its place and the ones that fixed it. The newest took over from all of them.
  const pieceOf = new Map<string, NestNode>()
  const pieces = chains.map((chain) => {
    const newer = newest.get(chain[0]!.id)!
    // a fix takes over the checks of what it fixes, not its run with your real data: that is still to come
    const last = { ...newer, awaitsRealRun: chain.some((w) => w.awaitsRealRun && w.status === 'done' && !replaced(w)) }
    const kids = chain.map((w) => leaf(w.id === last.id ? last : { ...w, later: w.later || last.id }))
    const node = chain.length === 1 ? kids[0]! : make({ id: `versions:${last.id}`, kind: 'versions', flow: last, name: last.name, kids, ...said(last, stateOfFlow(last, now, finished)) })
    for (const w of chain) pieceOf.set(w.id, node)
    return node
  })

  // 2. What was cut from one workflow lies in one circle, and what was cut from a piece of it in a circle in there. A piece lies in one circle only:
  //    the first cut that names it.
  const key = (id: string): NestNode | string => pieceOf.get(id) ?? id
  const cuts = new Map<NestNode | string, Cut>()
  for (const g of map.groups) {
    const had = cuts.get(key(g.workflow))
    if (had) had.holds.push(...g.holds)
    else cuts.set(key(g.workflow), { id: g.id, name: g.name, workflow: g.workflow, holds: [...g.holds], kids: [], up: null })
  }
  const holds = (outer: Cut, c: Cut | null): boolean => c !== null && (c === outer || holds(outer, c.up))
  const inside = new Set<NestNode>()
  for (const c of cuts.values())
    for (const piece of c.holds.map(key)) {
      const again = cuts.get(piece)
      if (again && again !== c) {
        if (again.up || holds(again, c)) continue
        again.up = c
        c.kids.push(again)
      } else if (typeof piece !== 'string' && !inside.has(piece)) {
        inside.add(piece)
        c.kids.push(piece)
      }
    }
  const circle = (c: Cut): NestNode[] => {
    const kids = c.kids.flatMap((k) => ('up' in k ? circle(k) : [k]))
    if (kids.length < 2) return kids
    return [make({ id: c.id, kind: 'split', flow: flows.get(c.workflow) ?? null, tag: tagOf(c.workflow), name: c.name, state: stateOfKids(kids), kids: inOrder(kids) })]
  }
  const level = [...cuts.values()].filter((c) => !c.up).flatMap(circle)
  level.push(...pieces.filter((p) => !inside.has(p)))

  const root = make({ id: 'run', kind: 'run', flow: null, name: title, state: stateOfKids(level), kids: byKind(inOrder(level), make) })
  return { root, byId }
}

/** In the order of the plan: by the lowest number inside. */
function inOrder(nodes: NestNode[]): NestNode[] {
  const first = (n: NestNode): number => (n.kids.length ? Math.min(...n.kids.map(first)) : num(n.id))
  return [...nodes].sort((a, b) => first(a) - first(b))
}

/** A crowded level, put together by the kind of work the plan gave each workflow. One kind only, or a plan that gave none, stays as it is. */
function byKind(nodes: NestNode[], make: (n: Made) => NestNode): NestNode[] {
  if (nodes.length <= CROWD) return nodes
  const kinds = new Map<string, NestNode[]>()
  for (const n of nodes) kinds.set(n.flow?.stage ?? '', [...(kinds.get(n.flow?.stage ?? '') ?? []), n])
  if (kinds.size < 2) return nodes
  return [...kinds].map(([kind, kids]) =>
    kids.length === 1 ? (kids[0] as NestNode) : make({ id: `kind:${kind}`, kind: 'kind', flow: null, name: kindName(kind), state: stateOfKids(kids), kids }),
  )
}

/** "technical_research" as a person writes it. */
export const kindName = (kind: string): string => {
  const words = kind.replace(/[_-]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Other work'
}

/* ---------- where you stand ---------- */

/** The circles from the whole run down to `node`, both ends included. */
export function pathTo(node: NestNode): NestNode[] {
  const path: NestNode[] = []
  for (let n: NestNode | null = node; n; n = n.parent) path.unshift(n)
  return path
}
/** The circle `id` names, or `at` when the tree has none of that name. */
export const enter = (nest: Nest, at: NestNode, id: string): NestNode => nest.byId.get(id) ?? at
/** The team that a circle lies in, or is; null in a run, which has one team. */
export const teamOf = (node: NestNode): NestNode | null => pathTo(node).find((n) => n.kind === 'team') ?? null
/** One step out. The whole run stays the whole run. */
export const leave = (at: NestNode): NestNode => at.parent ?? at
/** The circle that shows `id` among the ones beside it. You stay `at` when you stand in it, or when the tree has none of that name. */
export function around(nest: Nest, at: NestNode, id: string): NestNode {
  const n = nest.byId.get(id)
  return !n?.parent || pathTo(at).includes(n) ? at : n.parent
}

/** The run came to a plan. Without one there is nothing that it could go on with: the engine then begins again. True as long as the plan is not read. */
export const isPlanned = (nest: Nest | null): boolean => nest === null || nest.root.kids.length > 0

/** The workflows inside a circle (a workflow has itself). */
export const flowsIn = (node: NestNode): NestNode[] => (node.kind === 'flow' ? [node] : node.kids.flatMap(flowsIn))

/* ---------- files: what goes into a circle, what it makes, who reads it ---------- */

export interface MadeFile {
  path: string
  size: number | null
  by: NestNode
}
/** One thing a circle was made from: a file of a workflow outside it, or, with no path, a workflow that it read while no record says which file. */
export interface SourceLink {
  path: string
  by: NestNode
}
/** One workflow outside that reads from this circle, with the files the record names for it (none: it read the workflow, and which file is not recorded). */
export interface ReaderLink {
  node: NestNode
  files: string[]
}
export interface Through {
  made: MadeFile[]
  from: SourceLink[]
  readers: ReaderLink[]
}

/** What crosses the edge of a circle. Links between two workflows inside it stay inside, and are not told. */
export function through(nest: Nest, node: NestNode): Through {
  const mine = flowsIn(node)
  const inside = new Set(mine.map((n) => n.id))
  const all = flowsIn(nest.root)
  const made: MadeFile[] = mine.flatMap((n) => (n.flow?.files ?? []).map((f) => ({ path: f.path, size: f.size, by: n })))
  const makers = new Map<string, NestNode[]>()
  for (const n of all) for (const f of n.flow?.files ?? []) makers.set(f.path, [...(makers.get(f.path) ?? []), n])

  const from = new Map<string, SourceLink>()
  for (const n of mine) {
    const named = new Set<string>()
    for (const path of n.flow?.given ?? []) {
      const by = (makers.get(path) ?? []).filter((m) => m.id !== n.id)
      for (const m of by) named.add(m.id)
      const outside = by.filter((m) => !inside.has(m.id))
      for (const m of outside) from.set(`${m.id} ${path}`, { path, by: m })
    }
    for (const id of n.flow?.reads ?? []) {
      const by = nest.byId.get(id)
      if (by && !named.has(id) && !inside.has(id)) from.set(`${id} `, { path: '', by })
    }
  }

  const readers: ReaderLink[] = []
  const paths = new Set(made.map((f) => f.path))
  for (const n of all) {
    if (inside.has(n.id)) continue
    const files = (n.flow?.given ?? []).filter((p) => paths.has(p))
    if (files.length || (n.flow?.reads ?? []).some((id) => inside.has(id))) readers.push({ node: n, files })
  }
  return { made, from: [...from.values()], readers }
}
