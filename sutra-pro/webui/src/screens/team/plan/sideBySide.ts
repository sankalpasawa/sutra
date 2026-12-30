import type { RunGraph } from '../../../api/runGraph'
import { howLong } from '../../../lib/when'
import { isMade } from '../map/nest'
import type { Nest } from '../map/nest'

/** Two workflows that write one file are named up to this many times: the rest of them says nothing new. */
const NAMED = 3

/** What the plan cannot show as a list: how many workflows may be built at once, which of them wait for each other because they write the same file, and
 *  how much time that has saved. */
export function sideBySide(graph: RunGraph | null, nest: Nest, working: boolean): string[] {
  if (!graph) return []
  const waits = (id: string): boolean => {
    const n = nest.byId.get(id)
    return n !== undefined && !isMade(n) && n.state !== 'ask'
  }
  const tag = (id: string): string => nest.byId.get(id)?.tag ?? ''
  const saved = graph.waves.reduce((sum, w) => sum + w.savedSeconds, 0)
  return [
    working && graph.cap > 1 ? `Up to ${graph.cap} workflows are built at the same time.` : '',
    ...graph.edges.flatMap((e) => (e.type === 'conflict' && waits(e.a) && waits(e.b) ? [`${tag(e.a)} and ${tag(e.b)} write the same file, so one waits for the other.`] : [])).slice(0, NAMED),
    saved >= 60 ? `Building side by side saved ${howLong(saved)}${working ? ' so far' : ''}.` : '',
  ].filter(Boolean)
}
