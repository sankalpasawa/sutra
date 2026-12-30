import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { subscribeEvents } from '../../api/events'
import type { DepartmentWire } from '../../api/orgTeams'
import type { ProjectNode } from '../../api/project'
import { fetchRunMap } from '../../api/runMap'
import type { RunMap } from '../../api/runMap'
import { fetchArtifacts, fetchDepartment, fetchTeamState } from '../../api/teamRun'
import type { ArtifactList, ChatRow, TeamState } from '../../api/teamRun'
import { stampOf } from '../team/side/words'
import { isActive } from './projectNest'

/** What one team recorded about its step. */
export interface TeamRead {
  dept: DepartmentWire
  /** The run is an earlier one of that team by now, and is read as one; undefined while it is the team's newest. */
  run: string | undefined
  /** Null while the step has no run. */
  state: TeamState | null
  chat: ChatRow[]
  map: RunMap | null
  made: ArtifactList | null
}
export interface Teams {
  /** By the id of the step. A step that is no team's work is not in it, and neither is a team that could not be read. */
  byStep: ReadonlyMap<string, TeamRead>
  /** The first read of all of them is over. */
  ready: boolean
  /** The steps whose team could not be read. */
  failed: readonly string[]
  reload: () => void
}

/** A team at work is read this often; one that is finished once. */
export const BEAT_MS = 3000
const COALESCE_MS = 400
const REFRESH_ON: ReadonlySet<string> = new Set(['task.updated', 'atom.updated', 'node.updated', 'chat.message', 'agent.session', 'server.resync'])
const TOPICS = ['task', 'atom', 'node', 'chat', 'agent', 'server']

interface Held extends TeamRead {
  /** What the step looked like when this was read, and what its run did: the same again needs no second read. */
  step: string
  stamp: string
}
const stepStamp = (n: ProjectNode): string => [n.state, n.run_id, n.attempt, n.ended_at].join()

/** The state of the step's run with every message. Only the messages after the ones held are asked for; when the two do not add up it is another run, and
 *  all of it is read. A team that has begun something new since answers for that, so the step's own run is then asked for by its name. */
async function readRun(dept: string, runId: string, had: Held | undefined): Promise<{ run: string | undefined; state: TeamState; chat: ChatRow[] }> {
  const read = async (run: string | undefined, held: ChatRow[]): Promise<{ run: string | undefined; state: TeamState; chat: ChatRow[] }> => {
    const got = await fetchTeamState(dept, held.length, run)
    const chat = [...held, ...got.rows]
    return got.state.total !== chat.length && held.length > 0 ? read(run, []) : { run, state: got.state, chat }
  }
  const now = await read(had?.run, had?.chat ?? []).catch((err: unknown) => {
    if (err instanceof ApiError && err.status === 404 && !had?.run) return null
    throw err
  })
  return now && (now.run || !now.state.runId || now.state.runId === runId) ? now : read(runId, [])
}

async function readTeam(n: ProjectNode, had: Held | undefined): Promise<Held> {
  const dept = n.dept_id as string, step = stepStamp(n)
  if (!n.run_id) return { dept: had?.dept ?? (await fetchDepartment(dept)), run: undefined, state: null, chat: [], map: null, made: null, step, stamp: '' }
  const same = had && had.step.split(',')[1] === n.run_id ? had : undefined
  const { run, state, chat } = await readRun(dept, n.run_id, same)
  const stamp = stampOf(state)
  if (same?.stamp === stamp && same.map && same.step === step) return { ...same, state, chat }
  const [wire, map, made] = await Promise.all([
    same?.state?.status === state.status ? same.dept : fetchDepartment(dept),
    fetchRunMap(dept, run).catch(() => same?.map ?? null),
    fetchArtifacts(dept, run).catch(() => same?.made ?? null),
  ])
  return { dept: wire, run, state, chat, map, made, step, stamp }
}

/** Everything the teams of a project recorded, each read by its own rhythm. */
export function useTeams(nodes: readonly ProjectNode[]): Teams {
  const [read, setRead] = useState<Omit<Teams, 'reload'>>({ byStep: new Map(), ready: false, failed: [] })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const held = useRef(new Map<string, Held>())
  const steps = useRef<readonly ProjectNode[]>([])
  steps.current = nodes.filter((n) => n.dept_id)
  const known = useRef(tick)
  const key = steps.current.map((n) => `${n.id}:${stepStamp(n)}`).join('|')

  useEffect(() => {
    let alive = true, busy = false, again = false
    let beat: ReturnType<typeof setTimeout> | null = null, coalesce: ReturnType<typeof setTimeout> | null = null
    let all = known.current !== tick
    known.current = tick

    async function round(): Promise<void> {
      if (busy) {
        again = true
        return
      }
      busy = true
      const every = all
      all = false
      const failed: string[] = []
      const now = new Map<string, Held>()
      await Promise.all(
        steps.current.map(async (n) => {
          const had = held.current.get(n.id)
          const settled = had && !every && !isActive(n) && had.step === stepStamp(n) && (had.map !== null || !n.run_id)
          try {
            now.set(n.id, settled ? had : await readTeam(n, had))
          } catch {
            if (had) now.set(n.id, had)
            else failed.push(n.id)
          }
        }),
      )
      busy = false
      if (!alive) return
      held.current = now
      setRead({ byStep: new Map(steps.current.flatMap((n) => (now.has(n.id) ? [[n.id, now.get(n.id) as TeamRead]] : []))), ready: true, failed })
      if (beat !== null) clearTimeout(beat)
      if (again) {
        again = false
        void round()
      } else if (failed.length || steps.current.some(isActive)) beat = setTimeout(() => void round(), BEAT_MS)
    }

    void round()
    const unsubscribe = subscribeEvents((e) => {
      if (!REFRESH_ON.has(e.type) || coalesce !== null) return
      coalesce = setTimeout(() => {
        coalesce = null
        void round()
      }, COALESCE_MS)
    }, TOPICS)
    return () => {
      alive = false
      if (beat !== null) clearTimeout(beat)
      if (coalesce !== null) clearTimeout(coalesce)
      unsubscribe()
    }
  }, [key, tick])

  return { ...read, reload }
}
