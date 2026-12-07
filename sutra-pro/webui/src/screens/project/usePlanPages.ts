import { useEffect, useRef, useState } from 'react'
import { fetchArtifacts } from '../../api/teamRun'
import { pageOf } from '../team/PagePreview'

/** How often the plan's teams are asked again while the plan is going: a team that starts writing its page in the middle of a step (no step changes
 *  state when it does) must still get its tab. */
export const PAGES_REFRESH_MS = 10_000

export type PlanPages =
  /** The first read of the teams is out: the Page tab is neither there nor absent yet. */
  | { status: 'loading' }
  /** The teams of the plan that have made a page, in the order the plan names them. */
  | { status: 'ready'; teams: string[] }

/** Which teams of a plan have made a page: `GET /api/artifacts?dept=` for each (the team's own run, which is what its own Page tab shows), and a team has a page
 *  when that list holds a deliverable of the `page` form (`pageOf`, the team page's own rule). Read again when `stamp` moves (a step changed) and, while the
 *  plan `live`s, every `PAGES_REFRESH_MS`. A read that fails keeps what that team was last known to be: a hiccup never takes a tab away. */
export function usePlanPages(depts: readonly string[], stamp: string, live: boolean): PlanPages {
  const key = depts.join('|')
  const [read, setRead] = useState<PlanPages>(depts.length === 0 ? { status: 'ready', teams: [] } : { status: 'loading' })
  const [tick, setTick] = useState(0)
  const known = useRef<Map<string, boolean>>(new Map())

  useEffect(() => {
    if (depts.length === 0) {
      setRead({ status: 'ready', teams: [] })
      return
    }
    let alive = true
    Promise.all(
      depts.map((dept) =>
        fetchArtifacts(dept).then(
          (list) => {
            known.current.set(dept, pageOf(list) !== null)
            return dept
          },
          () => dept,
        ),
      ),
    ).then(() => {
      if (alive) setRead({ status: 'ready', teams: depts.filter((d) => known.current.get(d) === true) })
    })
    return () => {
      alive = false
    }
    // `depts` is read through `key`: a new array of the same teams is no new question
  }, [key, stamp, tick])

  useEffect(() => {
    if (!live || depts.length === 0) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setTick((n) => n + 1)
    }, PAGES_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [live, key])

  return read
}
