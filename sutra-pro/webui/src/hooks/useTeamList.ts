import { useSyncExternalStore } from 'react'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { fetchTeamRows } from '../api/orgTeams'
import type { TeamRow } from '../api/orgTeams'

export type TeamListStatus = 'loading' | 'ready' | 'error'

export interface TeamListState {
  /** loading: the first read is out (or, outside the served app, never asked); error: the first read failed. */
  status: TeamListStatus
  teams: TeamRow[]
  /** Read both lists again now. */
  reload: () => void
}

interface TeamListDeps {
  live: boolean
  read: () => Promise<TeamRow[]>
  /** Calls `onChange` on every event that can change a team; returns the way to stop. */
  watch: (onChange: () => void) => () => void
}

interface TeamListStore {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => TeamListState
}

/** The stream frames that change a team's state or its open questions (as the Agent Org cards always followed them). */
const TEAM_LIST_EVENTS: ReadonlySet<string> = new Set(['node.updated', 'needs_you.changed', 'task.updated', 'chart.changed', 'server.resync'])
const TEAM_LIST_TOPICS = ['node', 'needs_you', 'task', 'chart', 'server']

/** One list of teams for the whole page: GET /api/departments + GET /api/needs-you, read once however many parts of the page
 *  show it, and read again on the stream frames above. A failed refresh keeps the last good list; only a first read that
 *  fails shows `error`. Outside the served app nothing is read (never a sample team). */
function createTeamListStore(deps: TeamListDeps): TeamListStore {
  const listeners = new Set<() => void>()
  let stop: (() => void) | null = null
  let inflight = false
  let again = false // a change arrived while a read was out: that read may predate it, so read once more

  const reload = (): void => {
    void refresh()
  }
  let state: TeamListState = { status: 'loading', teams: [], reload }

  const set = (patch: Partial<TeamListState>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }

  async function refresh(): Promise<void> {
    if (!deps.live) return
    if (inflight) {
      again = true
      return
    }
    inflight = true
    try {
      set({ status: 'ready', teams: await deps.read() })
    } catch {
      if (state.status !== 'ready') set({ status: 'error' })
    } finally {
      inflight = false
    }
    if (again) {
      again = false
      void refresh()
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    if (listeners.size === 1 && deps.live) {
      stop = deps.watch(reload)
      if (!inflight) void refresh() // a page that mounts again while its first read is out waits for that read
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return
      stop?.()
      stop = null
    }
  }

  return { subscribe, getSnapshot: () => state }
}

const teamListStore = createTeamListStore({
  live: LIVE,
  read: fetchTeamRows,
  watch: (onChange) =>
    subscribeEvents((e) => {
      if (TEAM_LIST_EVENTS.has(e.type)) onChange()
    }, TEAM_LIST_TOPICS),
})

/** Every team (the owner's "projects"), shared by the sidebar, the Agent Org cards, the Start picker, the Map and the team
 *  page: one read for all of them, one tone per team (api/orgTeams.ts teamTone). */
export function useTeamList(): TeamListState {
  return useSyncExternalStore(teamListStore.subscribe, teamListStore.getSnapshot, teamListStore.getSnapshot)
}
