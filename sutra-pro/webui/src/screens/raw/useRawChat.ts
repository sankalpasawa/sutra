import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BOOT } from '../../api/config'
import { PAGE_SIZE, fetchAgentLive, fetchCall, fetchCalls, fetchDepartments, fetchRunList } from '../../api/rawchat'
import type { CallListResult, Department, LiveAgent, RawCallFull, RunRow } from '../../api/rawchat'
import { fetchStanding } from '../../api/org'
import { usePagedList, useRequestSequence } from '../../hooks/usePagedList'
import type { PagedList } from '../../hooks/usePagedList'
import { useAnswer } from './useAnswer'
import type { Answer } from './useAnswer'

/** How often a run at work is read again. */
export const POLL_MS = 2000

/** What the address asks for: a team, one of its runs ('' is the newest), one of its agents, and words. */
export interface Asked {
  team: string
  run: string
  fn: string
  q: string
}
/** The open one: a call by its number, or an agent that writes now by its name. */
export type Pick = { call: number } | { live: string } | null

interface ListState {
  key: string
  status: 'loading' | 'ready' | 'failed'
  list: CallListResult | null
  /** The last read failed: what is shown is the one before. */
  stale: boolean
}
const LIVE = 'live:'
const pickOf = (raw: string | null): Pick => (!raw ? null : raw.startsWith(LIVE) ? { live: raw.slice(LIVE.length) } : /^\d+$/.test(raw) ? { call: Number(raw) } : null)

/** The teams, the one that worked last first: without a team in the address its calls are shown. The order they were made in serves when nobody can say. */
async function fetchTeams(): Promise<Department[]> {
  const all = await fetchDepartments()
  const known = all.length > 1 ? await fetchStanding().catch(() => null) : null
  const last = (t: Department): string => known?.get(t.id)?.lastAt ?? ''
  return known ? [...all].sort((a, b) => last(b).localeCompare(last(a))) : all
}

export interface RawChat {
  teams: Answer<Department[]> & { again: () => void }
  runs: Answer<RunRow[]> & { again: () => void }
  asked: Asked
  /** Another team, run, agent or word: a new list from its first page. */
  ask: (part: Partial<Asked>, replace?: boolean) => void
  list: ListState
  pager: PagedList
  reload: () => void
  writing: LiveAgent[]
  pick: Pick
  /** The address names the open one; else it is the newest call, opened by itself. */
  picked: boolean
  open: (pick: Pick) => void
  call: Answer<RawCallFull | null> & { again: () => void }
  /** The agent's whole session is shown and not the one call. */
  whole: boolean
  setWhole: (on: boolean) => void
}

/** Everything that Raw chat shows, by its address: `team`, `run`, `fn` and `q` say which calls, `page` which part of them, `call` which one is open and
 *  `show=session` that it is the whole session. The links of other pages (`rawRoute`) and a reload lead to the same place. */
export function useRawChat(): RawChat {
  const [params, setParams] = useSearchParams()
  const now = useRef({ params, setParams })
  now.current = { params, setParams }

  const teams = useAnswer('teams', fetchTeams)
  const team = params.get('team') || BOOT.dept || teams.data?.[0]?.id || ''
  const run = params.get('run') ?? ''
  const fn = params.get('fn') ?? ''
  const q = (params.get('q') ?? '').trim()
  const asked = useMemo<Asked>(() => ({ team, run, fn, q }), [team, run, fn, q])
  const runs = useAnswer(team, () => fetchRunList(team))

  const key = team && [team, run, fn, q].join('\n')
  const [had, setHad] = useState<ListState>({ key: '', status: 'loading', list: null, stale: false })
  const list: ListState = had.key === key ? had : { key, status: 'loading', list: null, stale: false }
  const [writing, setWriting] = useState<LiveAgent[]>([])
  const pager = usePagedList({ total: list.list ? list.list.matched : null, defaultSize: PAGE_SIZE, mode: 'url' })
  const { offset, limit } = pager
  const [tick, setTick] = useState(0)
  const { begin } = useRequestSequence()

  useEffect(() => {
    if (!key) return
    const current = begin()
    let timer: ReturnType<typeof setTimeout> | undefined
    let live = false
    const read = (): void => {
      fetchCalls({ dept: team, run, fn, q, offset, limit }).then(
        (answer) => {
          if (!current()) return
          setHad({ key, status: 'ready', list: answer, stale: false })
          live = answer.live
          if (!live) setWriting([])
          else timer = setTimeout(follow, POLL_MS)
        },
        () => {
          if (!current()) return
          setHad((was) => (was.key === key && was.list ? { ...was, stale: true } : { key, status: 'failed', list: null, stale: false }))
          if (live) timer = setTimeout(follow, POLL_MS) // a run at work is read on after one lost answer
        },
      )
    }
    const follow = (): void => {
      fetchAgentLive(team, run)
        .catch(() => [])
        .then((agents) => {
          if (!current()) return
          setWriting(agents)
          read()
        })
    }
    read()
    return () => clearTimeout(timer)
  }, [begin, key, team, run, fn, q, offset, limit, tick])
  useEffect(() => setWriting([]), [team, run])

  // The newest call opens by itself, and stays the open one while newer ones come in: nothing is taken away from under a reader.
  const named = pickOf(params.get('call'))
  const first = useRef<{ key: string; id: number } | null>(null)
  if (first.current?.key !== key) first.current = null
  if (!first.current && list.list?.calls[0]) first.current = { key, id: list.list.calls[0].id }
  const pick: Pick = named ?? (first.current ? { call: first.current.id } : null)
  const id = pick && 'call' in pick ? pick.call : null
  const call = useAnswer(id !== null && team ? [team, run, id].join('\n') : '', () => fetchCall(team, run, id ?? 0))

  const write = useCallback((change: (to: URLSearchParams) => void, replace = false): void => {
    const to = new URLSearchParams(now.current.params)
    change(to)
    now.current.setParams(to, { replace })
  }, [])
  const ask = useCallback(
    (part: Partial<Asked>, replace = false): void =>
      write((to) => {
        const next: Asked = { ...asked, ...part }
        // a workflow belongs to one run
        if (part.team !== undefined || (part.run !== undefined && /^W/.test(next.fn))) next.fn = part.fn ?? ''
        if (part.team !== undefined) next.run = part.run ?? ''
        for (const k of ['page', 'call', 'show']) to.delete(k)
        for (const k of ['team', 'run', 'fn', 'q'] as const) {
          if (next[k]) to.set(k, next[k])
          else to.delete(k)
        }
      }, replace),
    [asked, write],
  )
  const open = useCallback(
    (next: Pick): void =>
      write((to) => {
        if (!next) for (const k of ['call', 'show']) to.delete(k)
        else to.set('call', 'call' in next ? String(next.call) : LIVE + next.live)
      }),
    [write],
  )
  const setWhole = (on: boolean): void =>
    write((to) => {
      if (id !== null) to.set('call', String(id))
      if (on) to.set('show', 'session')
      else to.delete('show')
    }, true)

  return { teams, runs, asked, ask, list, pager, reload: useCallback(() => setTick((t) => t + 1), []), writing, pick, picked: named !== null, open, call, whole: params.get('show') === 'session', setWhole }
}
