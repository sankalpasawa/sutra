import { useCallback, useEffect, useMemo, useState } from 'react'
import { subscribeEvents } from '../../api/events'
import { fetchChanges, fetchChart, fetchChartNotes, fetchStanding, fetchTeamCosts } from '../../api/org'
import type { Change, Chart, ChartNote } from '../../api/org'
import { useSectionsStore } from '../../hooks/useSections'
import { useTeamList } from '../../hooks/useTeamList'
import { useUnseenMessages } from '../../hooks/useUnseenMessages'
import { orgGroups, orgTeams } from './teams'
import type { OrgGroup, OrgTeam } from './teams'

/** One answer of the server that is read again when something it speaks of has changed. What was read stays when a later read fails. */
interface Answer<T> {
  data: T | null
  failed: boolean
  /** Why the last read failed. */
  error?: unknown
  again: () => void
}

const TOPICS = ['chart', 'node', 'task', 'needs_you', 'usage', 'server']
/** A run sends many events in a second; the teams are read again after they have settled, and at least this far apart. */
const REST = 1200

function useAnswer<T>(read: () => Promise<T>, on: RegExp): Answer<T> {
  const [state, setState] = useState<{ data: T | null; failed: boolean; error?: unknown }>({ data: null, failed: false })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true, wait = 0
    const load = (): void => {
      wait = 0
      read().then(
        (data) => alive && setState({ data, failed: false }),
        (error: unknown) => alive && setState((was) => ({ ...was, failed: true, error })),
      )
    }
    load()
    const stop = subscribeEvents((e) => {
      if (on.test(e.type) && !wait) wait = window.setTimeout(load, REST)
    }, TOPICS)
    return () => {
      alive = false
      window.clearTimeout(wait)
      stop()
    }
  }, [read, on, tick])
  const again = useCallback(() => setTick((n) => n + 1), [])
  return useMemo(() => ({ ...state, again }), [state, again])
}

const CHART = /^(chart\.|server\.resync)/
const RUNS = /^(chart\.|task\.|node\.|server\.resync)/
const MONEY = /^(usage\.|server\.resync)/
const monthCosts = (): Promise<ReadonlyMap<string, number>> => fetchTeamCosts('month')

export interface Org {
  status: 'loading' | 'ready' | 'error'
  /** Why the teams could not be read. */
  error?: unknown
  /** Every team, the archived ones too. */
  teams: OrgTeam[]
  /** The teams that are not archived, as they stand together. */
  groups: OrgGroup[]
  chart: Chart | null
  /** What each team cost this month; null while the server has not said. */
  costs: ReadonlyMap<string, number> | null
  changes: Answer<Change[]>
  notes: Answer<ChartNote[]>
  reload: () => void
}

/** Everything the Agent Org shows, from one list of teams, so that its map, its list and its card can never disagree. */
export function useOrg(): Org {
  const list = useTeamList(), { doc } = useSectionsStore(), unread = useUnseenMessages()
  const standing = useAnswer(fetchStanding, RUNS), chart = useAnswer(fetchChart, CHART), costs = useAnswer(monthCosts, MONEY)
  const changes = useAnswer(fetchChanges, CHART), notes = useAnswer(fetchChartNotes, CHART)
  const teams = useMemo(() => orgTeams(list.teams, standing.data, doc, unread), [list.teams, standing.data, doc, unread])
  const groups = useMemo(() => orgGroups(teams, doc), [teams, doc])
  const again = [list.reload, standing.again, chart.again, changes.again, notes.again]
  // what is read first has to stand before the picture: a circle that jumps from one place to another is worse than a short wait
  const ready = list.status === 'ready' && (standing.data !== null || standing.failed)
  return { status: list.status === 'error' ? 'error' : ready ? 'ready' : 'loading', error: list.error, teams, groups, chart: chart.data, costs: costs.data, changes, notes, reload: () => again.forEach((f) => f()) }
}
