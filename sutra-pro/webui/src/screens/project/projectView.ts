import type { ProjectNode } from '../../api/project'
import type { RunTab, RunView } from '../team/RunContext'
import { readView } from '../team/run/address'

export interface Facts {
  steps: readonly ProjectNode[]
  /** One of the teams has made a page. */
  hasPage: boolean
  wide: boolean
}

/** What older links call the views of a project: the work, how it was made, and what came out of it. */
const OLD = (hasPage: boolean): Readonly<Record<string, RunTab>> => ({ work: 'map', result: hasPage ? 'page' : 'files' })

/** Where the page of a project stands, read from its address. It is the address of a run (team/run/address.ts); a circle, a file and what stands at the
 *  right have the id of a step in front. A team can be named instead of its step (`team=web-design`). */
export function readProjectView(q: URLSearchParams, { steps, hasPage, wide }: Facts): RunView {
  const asked = q.get('tab') ?? '', now = new URLSearchParams(q)
  const moved = OLD(hasPage)[asked]
  if (moved) now.set('tab', moved)
  const step = steps.find((n) => n.dept_id && n.dept_id === q.get('team'))
  if (step && !q.get('at')) now.set('at', step.id)
  return readView(now, { tabs: ['map', ...(hasPage ? (['page'] as const) : []), 'plan', 'files'], docs: [], wide })
}
