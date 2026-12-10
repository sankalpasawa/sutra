import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { fetchTeamState } from '../api/teamRun'
import { DEPT_ID_RE } from '../api/teams'

/** team id -> seconds that team's live run has been quiet (D611); a team with no entry, or null, is not known to be quiet. */
export type QuietByTeam = Readonly<Record<string, number | null>>

/** Quiet is a matter of time, not of events: while a verdict is wanted and the tab is visible it is read again this often. */
export const QUIET_REFRESH_MS = 10_000

/* The ONE place the app reads a team's quiet verdict (`quiet.seconds` of `GET /api/state?dept=`, `TeamState.quietS`; the engine decides it, nothing here does).
 * Every surface that says Waiting instead of Working (the project header, the step cards, the sidebar and Start picker dots, the Agent Org cards and workflow
 * graph, the function cards) asks for the teams it shows and gets the same verdict. A team is read once per round however many surfaces ask about it, and only
 * while at least one does: no request per item, no request per surface. A team that cannot be read is not quiet; one nobody asks about any more is dropped. */

const watching = new Map<string, number>() // team id -> how many surfaces ask about it
const listeners = new Set<() => void>()
let verdicts: QuietByTeam = {}
let timer: number | null = null

const emit = (): void => listeners.forEach((l) => l())

function set(team: string, seconds: number | null): void {
  if (!watching.has(team) || verdicts[team] === seconds) return // a read that came back after the last surface left is dropped
  verdicts = { ...verdicts, [team]: seconds }
  emit()
}

function read(team: string): void {
  fetchTeamState(team, 1_000_000_000).then(
    (got) => set(team, got.state.quietS),
    () => set(team, null), // a team that cannot be read is not known to be quiet
  )
}

function watch(teams: readonly string[]): () => void {
  for (const team of teams) {
    watching.set(team, (watching.get(team) ?? 0) + 1)
    if (watching.get(team) === 1) read(team)
  }
  if (timer === null) {
    timer = window.setInterval(() => {
      if (!document.hidden) watching.forEach((_n, team) => read(team))
    }, QUIET_REFRESH_MS)
  }
  return () => {
    for (const team of teams) {
      const left = (watching.get(team) ?? 1) - 1
      if (left > 0) watching.set(team, left)
      else watching.delete(team)
    }
    if (watching.size === 0 && timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
    // a verdict nobody asks for is dropped (it would be stale when asked again), but a surface whose list changed leaves and asks again in the same tick: that one keeps it
    queueMicrotask(() => {
      const gone = Object.keys(verdicts).filter((t) => !watching.has(t))
      if (gone.length === 0) return
      verdicts = Object.fromEntries(Object.entries(verdicts).filter(([t]) => watching.has(t)))
      emit()
    })
  }
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
const snapshot = (): QuietByTeam => verdicts

/** The quiet verdict of each team in `teams` (a valid team id; each once), read at once and every 10 s while the tab is visible, shared with every other surface
 *  that asks. Empty until it has read some, and for a list that is empty or while `going` is false (nothing is read then). */
export function useTeamQuiet(teams: readonly string[], going = true): QuietByTeam {
  const key = going ? [...new Set(teams.filter((t) => DEPT_ID_RE.test(t)))].sort().join(',') : ''
  useEffect(() => (key ? watch(key.split(',')) : undefined), [key])
  const all = useSyncExternalStore(subscribe, snapshot, snapshot)
  return useMemo(() => {
    const asked = key ? key.split(',') : []
    return Object.fromEntries(asked.filter((t) => t in all).map((t) => [t, all[t]]))
  }, [key, all])
}
