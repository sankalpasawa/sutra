import type { State } from '../../../components/ui/Mark'
import { awaits, flowsIn, pathTo } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import type { Hand } from '../run/hands'

/** Which workflows the list shows: all, or those in one state. A stopped one has begun, and is told apart from one that nobody has touched. */
export type Pick = 'all' | 'real' | Extract<State, 'live' | 'wait' | 'ask' | 'bad' | 'stop' | 'done' | 'next'>
export const PICKS: ReadonlyArray<{ value: Pick; words: string }> = [
  { value: 'all', words: 'All' },
  { value: 'live', words: 'At work' },
  { value: 'wait', words: 'Waiting' },
  { value: 'ask', words: 'Needs you' },
  { value: 'bad', words: 'Failed' },
  { value: 'stop', words: 'Stopped' },
  { value: 'done', words: 'Done' },
  { value: 'real', words: 'Waits for real data' },
  { value: 'next', words: 'Not started' },
]

const pickOf = (n: NestNode): Pick | State => (awaits(n) ? 'real' : n.state)

export interface PlanRow {
  node: NestNode
  level: number
  /** A row that holds others: whether they are shown. null for a single workflow. */
  open: boolean | null
}

/** How many workflows of a run are in each state; `all` are those that still count. */
export function countsOf(nest: Nest): Record<Pick, number> {
  const counts: Record<Pick, number> = { all: nest.root.total, live: 0, wait: 0, ask: 0, bad: 0, stop: 0, done: 0, real: 0, next: 0 }
  for (const n of flowsIn(nest.root)) if (pickOf(n) in counts) counts[pickOf(n) as Pick] += 1
  return counts
}

/** With this many workflows the whole list fits on one screen. */
export const SMALL = 14

/** The circles that are open when nothing was pressed yet: all of them in a small plan; in a larger one the way to `of` (the workflow that is shown at the right), else to the one inside
 *  a circle that a builder has been at for the longest time. */
export function firstOpen(nest: Nest, hands: ReadonlyMap<string, Hand>, of = ''): ReadonlySet<string> {
  if (nest.root.total <= SMALL) return new Set(nest.byId.keys())
  const live = flowsIn(nest.root).filter((n) => (n.state === 'live' || n.state === 'bad' || n.state === 'ask') && n.parent !== nest.root)
  const began = (n: NestNode): number => hands.get(n.id)?.from ?? Infinity
  const to = nest.byId.get(of) ?? live.sort((a, b) => began(a) - began(b))[0]
  return new Set(to ? pathTo(to).map((n) => n.id) : [])
}

/** The rows of the list, in the order of the plan. With a state or words to find, only the workflows that fit are shown, and the circles around them are open. */
export function rowsOf(nest: Nest, { open, pick, find }: { open: ReadonlySet<string>; pick: Pick; find: string }): PlanRow[] {
  const words = find.trim().toLowerCase()
  const sifted = pick !== 'all' || words !== ''
  const fits = (n: NestNode): boolean => (pick === 'all' || pickOf(n) === pick) && (words === '' || `${n.tag} ${n.name}`.toLowerCase().includes(words))
  const rows = (nodes: readonly NestNode[], level: number): PlanRow[] =>
    nodes.flatMap((node): PlanRow[] => {
      if (node.kids.length === 0) return !sifted || fits(node) ? [{ node, level, open: null }] : []
      if (!sifted) return [{ node, level, open: open.has(node.id) }, ...(open.has(node.id) ? rows(node.kids, level + 1) : [])]
      const inside = rows(node.kids, level + 1)
      return inside.length > 0 ? [{ node, level, open: true }, ...inside] : fits(node) ? [{ node, level, open: false }] : []
    })
  return rows(nest.root.kids, 0)
}
